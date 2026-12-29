const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { JSDOM } = require('jsdom');

const repo = path.resolve(__dirname, '../..');
const modalsBundle = fs.readFileSync(path.join(repo, 'src/plugin-extensions/wc-admin-modals/assets/wc-admin-modals.js'), 'utf8');
const splitBridge = fs.readFileSync(path.join(repo, 'src/plugin-extensions/woocommerce-variation-split/assets/split.js'), 'utf8');
const imageMatchBridge = fs.readFileSync(path.join(repo, 'src/plugin-extensions/woocommerce-variation-inline/assets/image-match.js'), 'utf8');
const variationInlineScript = fs.readFileSync(path.join(repo, 'src/plugin-extensions/woocommerce-variation-inline/assets/variation-inline.js'), 'utf8');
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

    t.after(() => {
        window.oyisoWcModals?.closeAll?.();
        channels.forEach(ch => { ch.port1.close(); ch.port2.close(); });
        window.close();
        assert.deepEqual(errors, []);
    });

    window.eval(modalsBundle);
    extraSetup?.(window, $);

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

test('SkuConfirmModal renders editable single preview (prefix clear/restore, suffix, separator, manual override) and supports nested AlertDialog deletion', async t => {
    const env = createEnv(t, `<input id="_sku" value="VAPE" />`);
    let locked = 0;
    let unlocked = 0;
    let appliedResults = null;

    env.window.oyisoWcModals.openSkuConfirm({
        title: '变体 SKU (#55)',
        message: '',
        mode: 'all',
        variationId: 55,
        hasSku: true,
        currentSku: 'OLD-55',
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

    const prefixInput = env.window.document.querySelector('#oyiso-vi-sku-prefix');
    const singleInput = env.window.document.querySelector('#oyiso-vi-sku-single-input');
    assert.equal(prefixInput.value, 'VAPE', 'pre-fills prefix with parent SKU');
    assert.equal(singleInput.value, 'VAPE-BLUE-RAZZ-ICE');

    // Clearing prefix generates pure attribute SKU without falling back to parent SKU
    env.window.document.querySelector('.oyiso-wc-sku-input-clear').click();
    await flush();
    assert.equal(prefixInput.value, '');
    assert.equal(singleInput.value, 'BLUE-RAZZ-ICE');

    // Restoring parent SKU brings back VAPE
    env.window.document.querySelector('.oyiso-wc-sku-link-btn').click();
    await flush();
    assert.equal(prefixInput.value, 'VAPE');

    // Changing prefix, suffix mode & separator updates preview live
    setReactInput(env.window, prefixInput, 'PRO');
    await flush();
    assert.equal(singleInput.value, 'PRO-BLUE-RAZZ-ICE');

    assert.equal(env.window.document.querySelectorAll('#oyiso-vi-sku-modal .oyiso-segmented').length, 2, 'uses unified SettingsSegmentedControl for separator and suffix format');
    env.window.document.querySelector('[data-sku-suffix="abbr"]').click();
    await flush();
    assert.equal(singleInput.value, 'PRO-BRI');

    const sepButtons = env.window.document.querySelectorAll('[aria-label="SKU 分隔符"] .oyiso-segmented-item');
    sepButtons[1].click(); // '_'
    await flush();
    assert.equal(singleInput.value, 'PRO_BRI');

    // Direct manual edit in preview input overrides rule until reset
    setReactInput(env.window, singleInput, 'CUSTOM-SKU-55');
    await flush();
    assert.equal(singleInput.value, 'CUSTOM-SKU-55');
    assert.match(env.$('#oyiso-vi-sku-modal').text(), /手动/);

    // Clicking "删除 SKU" opens nested AlertDialog and executes mode=clear
    env.window.document.querySelector('.oyiso-wc-btn--danger-ghost').click();
    await flush();
    const alertDialog = env.window.document.querySelector('.oyiso-wc-modal-alert');
    assert.ok(alertDialog, 'nested delete alert dialog should open');
    assert.match(alertDialog.textContent, /删除变体 SKU \(#55\)/);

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

test('SkuConfirmModal batch mode resolves collisions deterministically, supports sequential numbers and live overwrite toggle', async t => {
    const env = createEnv(t, `<input id="_sku" value="VAPE" />`);
    env.window.oyisoWcModals.openSkuConfirm({
        title: '补全缺失 SKU',
        message: '',
        mode: 'missing',
        variationId: 0,
        hasSku: false,
        attrValues: [],
        config: {
            ajaxurl: 'https://vape.local/wp-admin/admin-ajax.php',
            nonce: 'sku-nonce',
            generate_sku_action: 'gen_sku',
            clear_covers_action: 'clear_covers',
        },
        bridge: {
            getProductId: () => 99,
            getParentSku: () => 'VAPE',
            lockEditor: () => {},
            unlockEditor: () => {},
            resetBulkDropdown: () => {},
            onSkuResults: () => {},
        },
    });
    await flush();
    assert.equal(env.requests.length, 1);
    env.requests[0].reply({
        success: true,
        data: {
            message: '将生成 2 个，跳过 1 个',
            results: [
                { variation_id: 1, sku: '', current_sku: 'EXISTING-1', attrs: ['Cola Ice'], skipped: true },
                { variation_id: 2, sku: 'VAPE-BLUE-RAZZ-ICE', current_sku: '', attrs: ['Blue Razz Ice'], skipped: false },
                { variation_id: 3, sku: 'VAPE-BLUE-RANCH-ICE', current_sku: '', attrs: ['Blue Ranch Ice'], skipped: false },
            ],
        },
    });
    await flush();

    const doc = env.window.document;
    // In missing mode (overwrite unchecked), only #2 and #3 appear (1 skipped)
    let rows = doc.querySelectorAll('.oyiso-wc-sku-preview-row');
    assert.equal(rows.length, 2);
    assert.match(doc.querySelector('.oyiso-wc-sku-preview-stats').textContent, /将更新 2 个 · 跳过 1 个/);

    // Switching to initials resolves collision deterministically (VAPE-BRI & VAPE-BRI-2) with zero extra requests
    doc.querySelector('[data-sku-suffix="abbr"]').click();
    await flush();
    assert.equal(env.requests.length, 1, 'recomputes client-side without extra AJAX');
    rows = doc.querySelectorAll('.oyiso-wc-sku-preview-row');
    assert.equal(rows[0].querySelector('.oyiso-wc-sku-preview-val').value, 'VAPE-BRI');
    assert.equal(rows[1].querySelector('.oyiso-wc-sku-preview-val').value, 'VAPE-BRI-2');

    // Toggling "覆盖已有 SKU" immediately includes #1 with overwrite badge and switches to sequential mode
    doc.querySelector('#oyiso-vi-sku-overwrite').click();
    await flush();
    rows = doc.querySelectorAll('.oyiso-wc-sku-preview-row');
    assert.equal(rows.length, 3);
    assert.ok(rows[0].querySelector('.oyiso-wc-sku-overwrite-badge'), 'shows overwrite indicator on existing SKU row');

    doc.querySelector('[data-sku-suffix="seq"]').click();
    await flush();
    rows = doc.querySelectorAll('.oyiso-wc-sku-preview-row');
    assert.equal(rows[0].querySelector('.oyiso-wc-sku-preview-val').value, 'VAPE-01');
    assert.equal(rows[1].querySelector('.oyiso-wc-sku-preview-val').value, 'VAPE-02');
    assert.equal(rows[2].querySelector('.oyiso-wc-sku-preview-val').value, 'VAPE-03');

    // Submitting sends mode=all + suffix_mode=seq + prefix_explicit=1
    doc.querySelector('#oyiso-vi-sku-modal .oyiso-wc-btn--primary').click();
    await flush();
    assert.equal(env.requests.length, 2);
    const submitParams = new URLSearchParams(env.requests[1].options.data);
    assert.equal(submitParams.get('mode'), 'all');
    assert.equal(submitParams.get('suffix_mode'), 'seq');
    assert.equal(submitParams.get('prefix_explicit'), '1');
});

test('SkuConfirmModal supports manual input for both single and batch modes, per-row edits, multi-line paste, and duplicate blocking', async t => {
    const env = createEnv(t, `<input id="_sku" value="VAPE" />`);
    let applied = null;
    const baseCfg = {
        ajaxurl: 'https://vape.local/wp-admin/admin-ajax.php',
        nonce: 'sku-nonce',
        generate_sku_action: 'gen_sku',
        clear_covers_action: 'clear_covers',
    };
    const baseBridge = {
        getProductId: () => 99,
        getParentSku: () => 'VAPE',
        lockEditor: () => {},
        unlockEditor: () => {},
        resetBulkDropdown: () => {},
        onSkuResults: results => { applied = results; },
    };

    // 1. Single variation switching to 手动输入 hides prefix grid, loads current SKU, and submits custom_sku
    env.window.oyisoWcModals.openSkuConfirm({
        title: '变体 SKU (#71)',
        message: '',
        mode: 'all',
        variationId: 71,
        hasSku: true,
        currentSku: 'EXIST-71',
        attrValues: ['Mint'],
        config: baseCfg,
        bridge: baseBridge,
    });
    await flush();

    const doc = env.window.document;
    doc.querySelector('[data-sku-suffix="manual"]').click();
    await flush();
    assert.equal(doc.querySelector('#oyiso-vi-sku-prefix'), null, 'manual single mode hides prefix input');
    const singleInput = doc.querySelector('#oyiso-vi-sku-single-input');
    assert.equal(singleInput.value, 'EXIST-71', 'switching to manual mode pre-fills current SKU');
    setReactInput(env.window, singleInput, 'MANUAL-71');
    await flush();
    doc.querySelector('#oyiso-vi-sku-modal .oyiso-wc-btn--primary').click();
    await flush();
    assert.equal(env.requests.length, 1);
    assert.equal(new URLSearchParams(env.requests[0].options.data).get('custom_sku'), 'MANUAL-71');
    env.requests[0].reply({ success: true, data: { message: '已保存 SKU：MANUAL-71', results: [{ variation_id: 71, sku: 'MANUAL-71' }] } });
    await flush();
    assert.deepEqual(JSON.parse(JSON.stringify(applied)), [{ variation_id: 71, sku: 'MANUAL-71' }]);

    // 2. Batch manual mode loads all variations' current SKUs, supports multi-line paste, blocks duplicates, and saves only changed rows
    env.window.oyisoWcModals.openSkuConfirm({
        title: '手动编辑全部 SKU',
        message: '',
        mode: 'manual',
        variationId: 0,
        hasSku: false,
        attrValues: [],
        config: baseCfg,
        bridge: baseBridge,
    });
    await flush();
    assert.equal(env.requests.length, 2);
    assert.equal(new URLSearchParams(env.requests[1].options.data).get('mode'), 'manual');
    env.requests[1].reply({
        success: true,
        data: {
            message: '共 3 个变体',
            results: [
                { variation_id: 11, sku: 'OLD-11', current_sku: 'OLD-11', attrs: ['Mango'], skipped: false },
                { variation_id: 12, sku: '', current_sku: '', attrs: ['Peach'], skipped: false },
                { variation_id: 13, sku: 'OLD-13', current_sku: 'OLD-13', attrs: ['Grape'], skipped: false },
            ],
        },
    });
    await flush();

    const rowInputs = doc.querySelectorAll('.oyiso-wc-sku-preview-val');
    assert.equal(rowInputs.length, 3);
    assert.equal(rowInputs[0].value, 'OLD-11');
    assert.equal(rowInputs[1].value, '');
    const primaryBtn = doc.querySelector('#oyiso-vi-sku-modal .oyiso-wc-btn--primary');
    assert.equal(primaryBtn.disabled, true, 'disabled when 0 rows changed in manual mode');

    // Duplicate detection blocks submit
    setReactInput(env.window, rowInputs[1], 'old-11');
    await flush();
    assert.equal(doc.querySelectorAll('.oyiso-wc-sku-preview-row.is-duplicate').length, 2, 'highlights duplicate rows');
    assert.equal(primaryBtn.disabled, true, 'blocks submit on duplicate SKUs');

    // Multi-line paste distributes values across rows and resolves duplicates
    const pasteEvent = new env.window.Event('paste', { bubbles: true, cancelable: true });
    pasteEvent.clipboardData = { getData: () => 'NEW-11\nNEW-12\nOLD-13\n' };
    rowInputs[0].dispatchEvent(pasteEvent);
    await flush();
    assert.equal(rowInputs[0].value, 'NEW-11');
    assert.equal(rowInputs[1].value, 'NEW-12');
    assert.equal(rowInputs[2].value, 'OLD-13');
    assert.equal(primaryBtn.disabled, false, 'enables submit when changed rows are unique');
    assert.match(primaryBtn.textContent, /保存 SKU \(2\)/);

    primaryBtn.click();
    await flush();
    assert.equal(env.requests.length, 3);
    const manualParams = new URLSearchParams(env.requests[2].options.data);
    assert.equal(manualParams.get('mode'), 'manual');
    assert.deepEqual(JSON.parse(manualParams.get('custom_skus')), { '11': 'NEW-11', '12': 'NEW-12' });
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

test('ImageMatchModal provides visual cover picker, status filters, cache preservation, safe overwrite/separator UX, and continue-matching flow', async t => {
    const galleryItems = [
        { id: 701, filename: 'mango.jpg', url: 'https://example.com/mango-thumb.jpg', preview_url: 'https://example.com/mango.jpg' },
        { id: 702, filename: 'peach.jpg', url: 'https://example.com/peach-thumb.jpg', preview_url: 'https://example.com/peach.jpg' },
        { id: 703, filename: 'grape.jpg', url: 'https://example.com/grape-thumb.jpg', preview_url: 'https://example.com/grape.jpg' },
        { id: 704, filename: 'mint.jpg', url: 'https://example.com/mint-thumb.jpg', preview_url: 'https://example.com/mint.jpg' },
        { id: 705, filename: 'berry.jpg', url: 'https://example.com/berry-thumb.jpg', preview_url: 'https://example.com/berry.jpg' },
        { id: 706, filename: 'cola.jpg', url: 'https://example.com/cola-thumb.jpg', preview_url: 'https://example.com/cola.jpg' },
    ];
    const html = `<input id="post_ID" value="88" />`
        + `<div id="product_images_container"><ul class="product_images">`
        + galleryItems.map(item => `<li class="image" data-attachment_id="${item.id}"></li>`).join('')
        + `</ul></div>`
        + `<div id="variable_product_options">`
        + `<div class="toolbar-top"><button type="button" class="button add_variation_manually">添加</button></div>`
        + [201, 202, 203].map((id, idx) => (
            `<div class="woocommerce_variation"><input class="variable_post_id" value="${id}" />`
            + `<input class="upload_image_id" value="${idx === 2 ? '900' : '0'}" />`
            + `<a class="upload_image_button"><img src="" /></a><span class="oyiso-vi-thumb"><img src="" /></span></div>`
        )).join('')
        + `</div>`;

    const env = createEnv(t, html, window => {
        window.oyisoVariationImageMatch = {
            ajaxurl: 'https://vape.local/wp-admin/admin-ajax.php',
            nonce: 'vim-nonce',
            preview_action: 'vim_preview',
            apply_action: 'vim_apply',
        };
        window.eval(imageMatchBridge);
    });

    await flush();
    env.$('.oyiso-vim-launch').trigger('click');
    await flush();
    assert.equal(env.requests.length, 1);

    const samplePayload = {
        success: true,
        data: {
            attribute: 'pa_flavour',
            attributes: [
                { id: 'pa_flavour', label: 'Flavors' },
                { id: 'pa_color', label: 'Color' },
            ],
            gallery: galleryItems,
            rows: [
                {
                    id: 201,
                    label: 'Mango',
                    value: 'Mango',
                    separator_invalid: false,
                    current_image_id: 0,
                    current_image_url: '',
                    current_gallery_ids: [],
                    candidates: [{ ...galleryItems[0], ambiguous: false }],
                    suggested_image_id: 701,
                },
                {
                    id: 202,
                    label: 'Mystery',
                    value: 'Mystery',
                    separator_invalid: false,
                    current_image_id: 0,
                    current_image_url: '',
                    current_gallery_ids: [],
                    candidates: [],
                    suggested_image_id: 0,
                },
                {
                    id: 203,
                    label: 'Peach',
                    value: 'Peach',
                    separator_invalid: false,
                    current_image_id: 900,
                    current_image_url: 'https://example.com/old-peach.jpg',
                    current_gallery_ids: [900],
                    candidates: [{ ...galleryItems[1], ambiguous: false }],
                    suggested_image_id: 702,
                },
            ],
        },
    };
    env.requests[0].reply(samplePayload);
    await flush();

    // 1. Attribute selector uses Base UI trigger button (not native <select>)
    const attrTrigger = env.window.document.querySelector('#oyiso-vim-attribute');
    assert.ok(attrTrigger, 'renders Base UI attribute select trigger');
    assert.notEqual(attrTrigger.tagName, 'SELECT');
    assert.equal(attrTrigger.textContent.trim(), 'Flavors');

    // Table renders 5 balanced columns (checkbox, 变体, 状态, 封面预览, 目标图片) with fixed header outside scroll viewport
    const headers = Array.from(env.window.document.querySelectorAll('#oyiso-vim-modal thead th'), th => th.textContent.trim());
    assert.deepEqual(headers, ['', '变体', '状态', '封面预览', '目标图片']);
    assert.ok(env.window.document.querySelector('#oyiso-vim-modal .oyiso-wc-vim-table-head thead'));
    assert.equal(env.window.document.querySelector('#oyiso-vim-modal .oyiso-wc-vim-table-scroll thead'), null, 'table header stays outside scroll box so vertical scrollbar never overlaps it');
    assert.equal(env.window.document.querySelector('tr[data-variation-id="201"] .oyiso-wc-vim-badge')?.dataset.tone, 'success');
    assert.ok(env.window.document.querySelector('tr[data-variation-id="201"] .oyiso-wc-vim-preview-pair img'));

    // CoverPicker CSS keeps clear button separate from chevron and neutralizes WP forms.css on search input
    const modalCss = fs.readFileSync(path.join(repo, 'src/plugin-extensions/wc-admin-modals/assets/wc-admin-modals.css'), 'utf8');
    assert.match(modalCss, /\.oyiso-wc-vim-picker-wrap\.has-clear\s+\.oyiso-wc-vim-picker-label\s*\{\s*padding-inline-end:\s*24px;/);
    assert.doesNotMatch(modalCss, /\.oyiso-wc-vim-picker-wrap\.has-clear\s+\.oyiso-wc-vim-picker-trigger/);
    assert.match(modalCss, /\.oyiso-wc-popover-popup\s+\.oyiso-wc-picker-search\s+input\[type="text"\]\.oyiso-wc-picker-search-input\s*\{[\s\S]*border:\s*0 !important;[\s\S]*box-shadow:\s*none !important;/);
    assert.match(modalCss, /\.oyiso-wc-vim-preview-pop\s*\{[\s\S]*padding:\s*6px;[\s\S]*border-radius:\s*10px;[\s\S]*box-sizing:\s*border-box;/);
    assert.match(modalCss, /\.oyiso-wc-vim-preview-frame\s*\{[\s\S]*inline-size:\s*100%;[\s\S]*aspect-ratio:\s*1 \/ 1;[\s\S]*border-radius:\s*5px;/);

    // 2. Status filter pills display exact bucket counts (total=3, eligible=1, pending=1, skipped=1)
    const filterButtons = Array.from(env.window.document.querySelectorAll('.oyiso-wc-vim-filter-pill'));
    assert.deepEqual(
        filterButtons.map(btn => btn.textContent.trim()),
        ['全部3', '可应用1', '待选图1', '已跳过1']
    );

    // Clicking "待选图" filters table down to unmatched row #202
    filterButtons[2].click();
    await flush();
    let visibleRowIds = Array.from(env.window.document.querySelectorAll('#oyiso-vim-modal tbody tr'), tr => tr.dataset.variationId);
    assert.deepEqual(visibleRowIds, ['202']);

    // 3. Visual CoverPicker opens with search box (gallery > 5), filters by filename, and selects cola.jpg
    const pickerTrigger = env.window.document.querySelector('tr[data-variation-id="202"] .oyiso-wc-vim-picker-trigger');
    pickerTrigger.click();
    await flush();
    const searchInput = env.window.document.querySelector('.oyiso-wc-picker-search-input');
    assert.ok(searchInput, 'shows filename search inside cover picker when gallery has > 5 images');
    setReactInput(env.window, searchInput, 'cola');
    await flush();
    const filteredOptions = env.window.document.querySelectorAll('.oyiso-wc-picker-option[data-image-id]');
    assert.equal(filteredOptions.length, 1);
    assert.equal(filteredOptions[0].dataset.imageId, '706');
    filteredOptions[0].click();
    await flush();

    // Row #202 is now eligible & checked, so pending filter shows clean zero-state with "查看全部" CTA
    assert.match(env.$('#oyiso-vim-modal').text(), /没有待选图的变体/);
    env.window.document.querySelector('.oyiso-wc-vim-empty-actions button').click();
    await flush();
    visibleRowIds = Array.from(env.window.document.querySelectorAll('#oyiso-vim-modal tbody tr'), tr => tr.dataset.variationId);
    assert.deepEqual(visibleRowIds, ['201', '202', '203']);
    assert.match(env.$('.oyiso-wc-modal-footer-meta').text(), /已选择 2 \/ 3 个变体/);

    // 4. Uncheck #201 manually, then toggle "覆盖已有封面" ON -> #201 stays unchecked while #203 auto-checks
    env.window.document.querySelector('tr[data-variation-id="201"] .oyiso-choice-checkbox').click();
    await flush();
    assert.match(env.$('.oyiso-wc-modal-footer-meta').text(), /已选择 1 \/ 3 个变体/);

    const checkboxes = env.window.document.querySelectorAll('.oyiso-wc-vim-controls .oyiso-choice-checkbox');
    checkboxes[0].click(); // 覆盖已有封面
    await flush();
    assert.equal(env.window.document.querySelector('tr[data-variation-id="201"] .oyiso-choice-checkbox').getAttribute('aria-checked'), 'false', 'preserves manual unchecked state on previously eligible row');
    assert.equal(env.window.document.querySelector('tr[data-variation-id="202"] .oyiso-choice-checkbox').getAttribute('aria-checked'), 'true');
    assert.equal(env.window.document.querySelector('tr[data-variation-id="203"] .oyiso-choice-checkbox').getAttribute('aria-checked'), 'true', 'auto-checks newly eligible row');

    // 5. Switching to media tab (empty actionable state) and back to gallery restores cached picks without refetching
    const sourceTabs = env.window.document.querySelectorAll('.oyiso-wc-vim-bar .oyiso-segmented-item');
    sourceTabs[1].click();
    await flush();
    assert.equal(env.requests.length, 1, 'switching to empty media tab makes no network request');
    assert.match(env.$('#oyiso-vim-modal').text(), /打开媒体库选图/);

    sourceTabs[0].click();
    await flush();
    assert.equal(env.requests.length, 1, 'returning to unchanged gallery tab restores cached scan without refetching');
    assert.equal(
        env.window.document.querySelector('tr[data-variation-id="202"] .oyiso-wc-vim-picker-label')?.textContent.trim(),
        'cola.jpg',
        'manual pick on #202 survives tab switch'
    );
    assert.equal(
        env.window.document.querySelector('tr[data-variation-id="201"] .oyiso-choice-checkbox').getAttribute('aria-checked'),
        'false',
        'manual unchecked state on #201 survives tab switch'
    );

    // 6. Enable multi-flavor, blur unchanged separator -> does NOT trigger redundant rescan; clicking preset chip does
    checkboxes[1].click(); // 多口味拆分
    await flush();
    assert.equal(env.requests.length, 2);
    env.requests[1].reply(samplePayload);
    await flush();

    const sepInput = env.window.document.querySelector('#oyiso-vim-separator');
    sepInput.focus();
    sepInput.blur();
    await flush();
    assert.equal(env.requests.length, 2, 'blurring unchanged separator must not trigger a redundant rescan');

    const plusChip = Array.from(env.window.document.querySelectorAll('.oyiso-wc-vim-sep-chip')).find(el => el.textContent.trim() === '+');
    plusChip.click();
    await flush();
    assert.equal(env.requests.length, 3, 'clicking preset separator chip scans immediately');
    assert.equal(new URLSearchParams(env.requests[2].options.data).get('separator'), '+');
    env.requests[2].reply(samplePayload);
    await flush();

    // 7. Apply covers -> footer switches to "继续匹配" + "完成"; clicking "继续匹配" rescans and re-enables editing
    env.window.document.querySelector('#oyiso-vim-modal .oyiso-wc-btn--primary').click();
    await flush();
    assert.equal(env.requests.length, 4);
    env.requests[3].reply({
        success: true,
        data: {
            results: [
                { variation_id: 201, success: true, message: '封面已保存', image_id: 701, url: galleryItems[0].url, gallery_ids: [701], gallery_html: '' },
                { variation_id: 203, success: true, message: '封面已保存', image_id: 702, url: galleryItems[1].url, gallery_ids: [702], gallery_html: '' },
            ],
        },
    });
    await flush();

    const footerButtons = Array.from(env.window.document.querySelectorAll('#oyiso-vim-modal .oyiso-wc-modal-footer button'));
    assert.deepEqual(footerButtons.map(b => b.textContent.trim()), ['继续匹配', '完成']);

    footerButtons[0].click(); // 继续匹配
    await flush();
    assert.equal(env.requests.length, 5, 'clicking 继续匹配 triggers a fresh rescan');
    env.requests[4].reply(samplePayload);
    await flush();
    assert.match(env.$('#oyiso-vim-modal .oyiso-wc-btn--primary').text(), /批量应用并保存/);
});

test('ImageMatchModal animates source tab cross-slide + height via SettingsSegmentedTabs and keeps in-flight scan alive', async t => {
    const html = `<input id="post_ID" value="88" />`
        + `<div id="product_images_container"><ul class="product_images"><li class="image" data-attachment_id="701"></li></ul></div>`
        + `<div id="variable_product_options">`
        + `<div class="toolbar-top"><button type="button" class="button add_variation_manually">添加</button></div>`
        + `<div class="woocommerce_variation"><input class="variable_post_id" value="201" /><input class="upload_image_id" value="0" />`
        + `<a class="upload_image_button"><img src="" /></a><span class="oyiso-vi-thumb"><img src="" /></span></div></div>`;

    const env = createEnv(t, html, window => {
        window.oyisoVariationImageMatch = {
            ajaxurl: 'https://vape.local/wp-admin/admin-ajax.php',
            nonce: 'vim-nonce',
            preview_action: 'vim_preview',
            apply_action: 'vim_apply',
        };
        window.eval(imageMatchBridge);
    });

    await flush();
    env.$('.oyiso-vim-launch').trigger('click');
    await flush();

    // Both source panels remain mounted; active panel 0 visible, inactive panel 1 hidden
    const panelsWrap = env.window.document.querySelector('[data-settings-tab-panels="oyiso-wc-vim-source"]');
    assert.ok(panelsWrap, 'renders SettingsSegmentedTabs animated panels wrapper');
    const panels = Array.from(panelsWrap.querySelectorAll('[data-settings-tab="oyiso-wc-vim-source"]'));
    assert.equal(panels.length, 2);
    assert.equal(panels[0].hidden, false);
    assert.equal(panels[1].hidden, true);
    assert.equal(env.requests.length, 1);
    const initialScan = env.requests[0];

    // Instrument WAAPI animate() + box measurements on wrapper and both panels
    const animations = [];
    const attachAnim = (el, role) => {
        el.animate = (keyframes, opts) => {
            const listeners = new Map();
            const anim = {
                role,
                keyframes,
                opts,
                cancel() {},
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

    let measureCount = 0;
    panelsWrap.getBoundingClientRect = () => {
        measureCount += 1;
        return measureCount === 1
            ? { width: 920, height: 340 }
            : { width: 920, height: 260 };
    };
    panels[0].getBoundingClientRect = () => ({ width: 910, height: 330 });
    panels[1].getBoundingClientRect = () => ({ width: 910, height: 250 });

    // Switch to media tab while gallery scan is still in flight -> animates forward and does NOT abort gallery scan
    const mediaTab = env.window.document.querySelector('[data-source-tab="media"]');
    const galleryTab = env.window.document.querySelector('[data-source-tab="gallery"]');
    mediaTab.click();
    await flush();

    assert.equal(initialScan.aborted, false, 'switching to media tab must not abort in-flight gallery scan');
    assert.ok(animations.some(a => a.role === 'wrap' && a.keyframes[0].height === '340px' && a.keyframes[1].height === '260px'), 'animates panels wrapper height');
    assert.ok(animations.some(a => a.role === 'panel-0' && a.keyframes[1].transform === 'translate3d(-16px, 0, 0)'), 'exiting gallery panel slides left');
    assert.ok(animations.some(a => a.role === 'panel-1' && a.keyframes[0].transform === 'translate3d(16px, 0, 0)'), 'entering media panel slides in from right');

    // Finish forward animation and resolve background gallery scan while on media tab
    animations.forEach(a => a.finish());
    animations.length = 0;
    assert.equal(panels[0].hidden, true);
    assert.equal(panels[1].hidden, false);

    initialScan.reply({
        success: true,
        data: {
            attribute: 'pa_flavour',
            attributes: [{ id: 'pa_flavour', label: 'Flavors' }],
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

    // Instrument inner panel box BEFORE returning to gallery so useSmoothHeight captures baseline 380px after tab unhides
    const innerPanel = panels[0].querySelector('.oyiso-wc-vim-panel-inner');
    let innerBox = { width: 910, height: 380 };
    const innerAnims = [];
    innerPanel.getBoundingClientRect = () => ({ ...innerBox });
    innerPanel.getClientRects = () => [{ ...innerBox }];
    innerPanel.animate = (keyframes, opts) => {
        const listeners = new Map();
        const anim = {
            keyframes,
            opts,
            cancel() {},
            addEventListener(name, fn) { listeners.set(name, fn); },
            finish() { listeners.get('finish')?.(); },
        };
        innerAnims.push(anim);
        return anim;
    };

    // Switch back to gallery -> slides in reverse direction and shows resolved rows with zero extra request
    measureCount = 0;
    panelsWrap.getBoundingClientRect = () => {
        measureCount += 1;
        return measureCount === 1
            ? { width: 920, height: 260 }
            : { width: 920, height: 340 };
    };
    galleryTab.click();
    await flush();

    assert.equal(env.requests.length, 1, 'returning to gallery reuses background-resolved scan without refetching');
    assert.ok(animations.some(a => a.role === 'panel-1' && a.keyframes[1].transform === 'translate3d(16px, 0, 0)'), 'exiting media panel slides right');
    assert.ok(animations.some(a => a.role === 'panel-0' && a.keyframes[0].transform === 'translate3d(-16px, 0, 0)'), 'entering gallery panel slides in from left');
    assert.equal(panels[0].querySelectorAll('tbody tr').length, 1);
    assert.match(panels[0].textContent, /Mango/);

    // Dynamic height/width change within the active panel (e.g. table -> loading -> rows) animates smoothly via useSmoothHeight
    animations.forEach(a => a.finish());
    innerAnims.length = 0;

    // Click 重新识别 -> loading state shrinks panel smoothly, then reply expands panel smoothly
    const rescanBtn = env.window.document.querySelector('.oyiso-wc-vim-bar-end button');
    innerBox = { width: 910, height: 252 };
    rescanBtn.click();
    await flush();
    assert.equal(env.requests.length, 2);
    assert.ok(innerAnims.length >= 1, 'animates panel height when transitioning from table to loading');
    assert.deepEqual(JSON.parse(JSON.stringify(innerAnims.at(-1).keyframes)), [
        { height: '380px' },
        { height: '252px' },
    ]);

    innerAnims.at(-1).finish();
    innerBox = { width: 930, height: 420 };
    env.requests[1].reply({
        success: true,
        data: {
            attribute: 'pa_flavour',
            attributes: [{ id: 'pa_flavour', label: 'Flavors' }],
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
    assert.deepEqual(JSON.parse(JSON.stringify(innerAnims.at(-1).keyframes)), [
        { height: '252px', width: '910px' },
        { height: '420px', width: '930px' },
    ], 'animates both height and width smoothly when scan results resize the modal');
});

test('all mobile bottom-sheet drawers across the plugin use unified 12px top radius', () => {
    const sheetFiles = [
        'src/_init.php',
        'src/admin/assets/modals.css',
        'src/admin/assets/settings.css',
        'src/ai-agent/assets/agent.css',
        'src/ai-agent/assets/model-settings.css',
        'src/notifications/order-email-html/assets/archive-manager.css',
        'src/plugin-extensions/wc-admin-modals/assets/wc-admin-modals.css',
        'src/plugin-extensions/woocommerce-checkout-maintenance/assets/checkout-maintenance.css',
        'src/plugin-extensions/woocommerce-variation-swatches/assets/swatches.css',
        'src/plugin-extensions/woocommerce-product-table/assets/css/product-table.css',
    ];
    for (const file of sheetFiles) {
        const content = fs.readFileSync(path.join(repo, file), 'utf8');
        assert.doesNotMatch(content, /border-radius:\s*20px\s+20px\s+0\s+0/, `${file} must not keep oversized 20px mobile sheet radius`);
        assert.match(content, /border-radius:\s*12px\s+12px\s+0\s+0/, `${file} should use unified 12px 12px 0 0 mobile sheet radius`);
    }
});

test('variation-inline renders accessible controls, stages inline price edits without auto-saving, supports Enter row-jump, explicit save/revert, and protects unsaved prices during non-price saves', async t => {
    const rowHtml = (id, price, sku) => (
        `<div class="woocommerce_variation">`
        + `<h3><strong>#${id}</strong></h3>`
        + `<div class="woocommerce_variable_attributes">`
        + `<input type="hidden" class="variable_post_id" value="${id}" />`
        + `<input type="hidden" class="upload_image_id" value="0" />`
        + `<a class="upload_image_button"><img src="https://example.com/placeholder.png" /></a>`
        + `<input type="text" name="variable_regular_price[${id}]" value="${price}" />`
        + `<input type="text" name="variable_sale_price[${id}]" value="" />`
        + `<select name="variable_stock_status[${id}]"><option value="instock" selected>In stock</option><option value="outofstock">Out</option><option value="onbackorder">Backorder</option></select>`
        + `<input type="checkbox" name="variable_enabled[${id}]" checked />`
        + `<input type="text" name="variable_sku[${id}]" value="${sku}" />`
        + `</div></div>`
    );

    const env = createEnv(
        t,
        `<form id="post"><input id="post_ID" value="88" /><div id="woocommerce-product-data"><div id="variable_product_options">`
        + rowHtml(301, '', '')
        + rowHtml(302, '19.9', 'SKU-302')
        + `</div></div></form>`,
        window => {
            window.oyisoVIConfig = {
                ajaxurl: 'https://vape.local/wp-admin/admin-ajax.php',
                action: 'oyiso_vi_save',
                nonce: 'vi-nonce',
                wc_decimal_sep: '.',
                placeholder_img_src: 'https://example.com/placeholder.png',
                enable_inline: true,
                enable_sku_batch: true,
            };
            window.oyisoVariationImageMatch = {
                ajaxurl: 'https://vape.local/wp-admin/admin-ajax.php',
                nonce: 'vim-nonce',
                preview_action: 'oyiso_vim_preview',
                apply_action: 'oyiso_vim_apply',
            };
            window.eval(imageMatchBridge);
            window.eval(variationInlineScript);
        }
    );

    await flush();

    const doc = env.window.document;
    const rows = doc.querySelectorAll('.woocommerce_variation');
    assert.equal(rows.length, 2);

    // Accessible button controls & status dots rendered
    const skuBtn1 = rows[0].querySelector('.oyiso-vi-sku-status');
    const skuBtn2 = rows[1].querySelector('.oyiso-vi-sku-status');
    assert.equal(skuBtn1.tagName, 'BUTTON');
    assert.equal(skuBtn1.classList.contains('oyiso-vi-sku-status-empty'), true);
    assert.equal(skuBtn2.classList.contains('oyiso-vi-sku-status-set'), true);
    assert.equal(rows[0].querySelector('.oyiso-vi-thumb-btn')?.tagName, 'BUTTON');
    assert.equal(rows[0].querySelector('.oyiso-vi-thumb-x')?.tagName, 'BUTTON');
    assert.equal(rows[0].querySelector(':scope > h3 > .oyiso-vi-thumb') !== null, true, 'cover thumbnail is mounted directly inside h3 left of attribute dropdown');

    // Reverse sync from expanded panel: SKU & regular_price enabling sale_price
    const panelSku1 = rows[0].querySelector('input[name="variable_sku[301]"]');
    env.$(panelSku1).val('NEW-301').trigger('input');
    assert.equal(skuBtn1.classList.contains('oyiso-vi-sku-status-set'), true, 'panel SKU input syncs back to inline SKU button');
    assert.equal(skuBtn1.getAttribute('data-sku'), 'NEW-301');

    const reg1 = rows[0].querySelector('.oyiso-vi-price[data-field="regular_price"]');
    const sale1 = rows[0].querySelector('.oyiso-vi-price[data-field="sale_price"]');
    const reg2 = rows[1].querySelector('.oyiso-vi-price[data-field="regular_price"]');
    const dirtyBar = doc.querySelector('.oyiso-vi-price-dirty-bar');
    assert.equal(sale1.disabled, true);
    assert.equal(dirtyBar.hidden, true);

    // Typing price, pressing Enter (jumps to next row without submitting form), and blurring must NOT auto-save
    let formSubmitted = false;
    env.$('#post').on('submit', e => { formSubmitted = true; e.preventDefault(); });
    reg1.focus();
    env.$(reg1).val('25.5').trigger('input');
    assert.equal(sale1.disabled, false);
    assert.equal(reg1.classList.contains('oyiso-vi-price-dirty'), true);
    assert.equal(rows[0].querySelector('input[name="variable_regular_price[301]"]').value, '25.5');
    assert.equal(rows[0].classList.contains('variation-needs-update'), true);
    assert.equal(dirtyBar.hidden, false);
    assert.match(dirtyBar.querySelector('.oyiso-vi-price-dirty-text').textContent, /待保存改价 \(1\)/);

    const enterEvent = env.$.Event('keydown', { key: 'Enter' });
    env.$(reg1).trigger(enterEvent);
    assert.equal(enterEvent.isDefaultPrevented(), true, 'Enter in inline price input must prevent post form submit');
    assert.equal(formSubmitted, false);
    assert.equal(env.window.document.activeElement, reg2, 'Enter moves focus to next variation price input');

    // Capture-phase submit guard blocks implicit Enter submission (submitter=null) while allowing explicit submit buttons
    const implicitSubmit = new env.window.Event('submit', { bubbles: true, cancelable: true });
    doc.querySelector('#post').dispatchEvent(implicitSubmit);
    assert.equal(implicitSubmit.defaultPrevented, true, 'implicit form#post submit after price Enter is blocked');
    assert.equal(formSubmitted, false);

    const publishBtn = doc.createElement('button');
    publishBtn.type = 'submit';
    doc.querySelector('#post').appendChild(publishBtn);
    const explicitSubmit = new env.window.Event('submit', { bubbles: true, cancelable: true });
    Object.defineProperty(explicitSubmit, 'submitter', { value: publishBtn });
    doc.querySelector('#post').dispatchEvent(explicitSubmit);
    assert.equal(formSubmitted, true, 'explicit form#post submit via Update button is never blocked');
    formSubmitted = false;

    env.$(reg1).trigger('blur');
    await flush();
    assert.equal(env.requests.length, 0, 'inline price typing, Enter, and blur must never auto-save via AJAX');

    // Clicking "还原" reverts dirty prices cleanly without firing AJAX
    dirtyBar.querySelector('.oyiso-vi-price-revert').click();
    assert.equal(reg1.value, '');
    assert.equal(sale1.disabled, true);
    assert.equal(reg1.classList.contains('oyiso-vi-price-dirty'), false);
    assert.equal(dirtyBar.hidden, true);
    assert.equal(env.requests.length, 0);

    // Explicit "保存改价" submits dirty prices and preserves dirty state on failure for retry/revert
    env.$(reg1).val('25.5').trigger('input');
    env.$(reg2).val('29.9').trigger('input');
    assert.match(dirtyBar.querySelector('.oyiso-vi-price-dirty-text').textContent, /待保存改价 \(2\)/);

    dirtyBar.querySelector('.oyiso-vi-price-save').click();
    await flush();
    assert.equal(env.requests.length, 2, 'explicit save submits all modified price fields');

    env.requests[0].reply({ success: true, data: {} });
    env.requests[1].reply({ success: false, data: { message: 'failed' } });
    await flush();
    assert.equal(reg1.classList.contains('oyiso-vi-saved'), true, 'successful save shows subtle saved confirmation');
    assert.equal(reg1.classList.contains('oyiso-vi-price-dirty'), false);
    assert.equal(reg2.classList.contains('oyiso-vi-save-error'), true, 'failed save marks input with error style');
    assert.equal(reg2.classList.contains('oyiso-vi-price-dirty'), true, 'failed save keeps dirty state so user can retry or revert');
    assert.equal(dirtyBar.hidden, false);
    assert.match(env.$('.oyiso-vi-price-error-tip').text(), /保存失败/);

    // Official WC save path: changing stock via dropdown on a variation with unsaved price must NOT leak the unsaved price
    env.window.oyisoVIConfig.variation_save_action = 'woocommerce_save_variations';
    env.window.oyisoVIConfig.variation_save_nonce = 'save-nonce';
    const stockBtn = rows[1].querySelector('.oyiso-vi-stock-btn');
    assert.equal(stockBtn.getAttribute('aria-haspopup'), 'listbox');
    assert.equal(stockBtn.getAttribute('aria-expanded'), 'false');
    stockBtn.click();
    assert.equal(stockBtn.getAttribute('aria-expanded'), 'true');
    const stockOptions = doc.querySelectorAll('.oyiso-vi-popover-option');
    assert.equal(stockOptions.length, 3, 'stock dropdown renders 3 states (有货 / 无货 / 预售)');
    assert.equal(stockOptions[0].getAttribute('aria-selected'), 'true');
    // Re-selecting current status closes popover without sending a redundant request
    stockOptions[0].click();
    await flush();
    assert.equal(env.requests.length, 2, 're-selecting current stock state sends no AJAX request');
    assert.equal(doc.querySelector('.oyiso-vi-popover'), null);
    // Directly jumping to 预售 (index 2) skips intermediate 无货 state in a single request
    stockBtn.click();
    doc.querySelectorAll('.oyiso-vi-popover-option')[2].click();
    await flush();
    assert.equal(env.requests.length, 3);
    const stockParams = new URLSearchParams(env.requests[2].options.data);
    assert.equal(stockParams.get('variable_stock_status[302]'), 'onbackorder', 'stock dropdown saves chosen state directly');
    assert.equal(stockParams.get('variable_regular_price[302]'), '19.9', 'non-price save substitutes last saved price instead of leaking unsaved draft');
    env.requests[2].reply('');
    await flush();
    assert.equal(stockBtn.getAttribute('data-status'), 'onbackorder');
    assert.equal(stockBtn.querySelector('.oyiso-vi-btn-text').textContent, '预售');
    assert.equal(stockBtn.classList.contains('oyiso-vi-orange'), true);
    assert.equal(reg2.classList.contains('oyiso-vi-price-dirty'), true, 'non-price save preserves unsaved price dirty state');
    assert.equal(rows[1].classList.contains('variation-needs-update'), true);

    // Bulk price apply on row 1 via official save must NOT clear unsaved dirty price on row 2
    rows[0].querySelector('.oyiso-vi-row-check').click();
    const bulkReg = doc.querySelector('.oyiso-vi-bulk-price[data-bulk-price="regular_price"]');
    env.$(bulkReg).val('35').trigger('input');
    doc.querySelector('.oyiso-vi-bulk-apply-price').click();
    await flush();
    assert.equal(env.requests.length, 4);
    env.requests[3].reply('');
    await flush();
    assert.equal(reg1.value, '35');
    assert.equal(reg1.classList.contains('oyiso-vi-price-dirty'), false);
    assert.equal(reg2.classList.contains('oyiso-vi-price-dirty'), true, 'saving one row price never clears dirty state on other unsaved rows');
    assert.equal(dirtyBar.hidden, false);
});

test('variation-inline enhances whole row (custom select, sort popover, edit chevron, AlertDialog remove) and supports multi-select bulk actions', async t => {
    const flavors = ['Any Flavors...', 'Black Dragon Ice', 'Blue Ranch Burst', 'Blue Razz Ice', 'Cola Ice', 'Juicy Peach Ice', 'Lemon Lime', 'Love 66', 'Mango Ice', 'Watermelon Ice'];
    const optionsHtml = selected => flavors.map((label, i) => {
        const val = i === 0 ? '' : label.toLowerCase().replace(/\s+/g, '-');
        return `<option value="${val}"${val === selected ? ' selected' : ''}>${label}</option>`;
    }).join('');

    const rowHtml = (id, loop, selectedFlavor, order, price, imageId) => (
        `<div class="woocommerce_variation wc-metabox closed">`
        + `<h3>`
        + `<a href="javascript:void(0)" class="edit_variation edit">Edit</a>`
        + `<a href="#" class="remove_variation delete" rel="${id}">Remove</a>`
        + `<div class="tips sort" data-tip="Drag"></div>`
        + `<strong>#${id}</strong>`
        + `<select name="attribute_pa_flavors[${loop}]">${optionsHtml(selectedFlavor)}</select>`
        + `<input type="hidden" class="variable_post_id" name="variable_post_id[${loop}]" value="${id}" />`
        + `<input type="hidden" class="variation_menu_order" name="variation_menu_order[${loop}]" value="${order}" />`
        + `</h3>`
        + `<div class="woocommerce_variable_attributes">`
        + `<input type="hidden" class="upload_image_id" value="${imageId}" />`
        + `<a class="upload_image_button"><img src="${imageId ? 'https://example.com/cover.jpg' : 'https://example.com/placeholder.png'}" /></a>`
        + `<input type="text" name="variable_regular_price[${loop}]" value="${price}" />`
        + `<input type="text" name="variable_sale_price[${loop}]" value="" />`
        + `<select name="variable_stock_status[${loop}]"><option value="instock" selected>In stock</option><option value="outofstock">Out</option><option value="onbackorder">Backorder</option></select>`
        + `<input type="checkbox" name="variable_enabled[${loop}]" checked />`
        + `<input type="text" name="variable_sku[${loop}]" value="" />`
        + `</div></div>`
    );

    let saveVariationsCalls = 0;
    const env = createEnv(
        t,
        `<form id="post"><input id="post_ID" value="99" /><div id="product_images_container"><ul class="product_images"><li class="image" data-attachment_id="701"></li></ul></div><div id="woocommerce-product-data"><div id="variable_product_options">`
        + `<div class="toolbar"><a class="expand_all" href="#">Expand</a><a class="close_all" href="#">Close</a><button type="button" class="button save-variation-changes" disabled>Save changes</button></div>`
        + `<div class="woocommerce_variations" data-total="3" data-page="1">`
        + rowHtml(401, 0, 'cola-ice', 0, '', 55)
        + rowHtml(402, 1, 'lemon-lime', 1, '20', 0)
        + rowHtml(403, 2, 'love-66', 2, '25', 0)
        + `</div></div></div></form>`,
        window => {
            window.woocommerce_admin_meta_boxes_variations = {
                ajax_url: 'https://vape.local/wp-admin/admin-ajax.php',
                delete_variations_nonce: 'del-nonce',
                variations_per_page: 15,
            };
            window.jQuery('#variable_product_options').on('click', 'button.save-variation-changes', () => {
                saveVariationsCalls += 1;
            });
            window.oyisoVIConfig = {
                ajaxurl: 'https://vape.local/wp-admin/admin-ajax.php',
                action: 'oyiso_vi_save',
                nonce: 'vi-nonce',
                wc_decimal_sep: '.',
                placeholder_img_src: 'https://example.com/placeholder.png',
                enable_inline: true,
                enable_sku_batch: true,
            };
            window.oyisoVariationImageMatch = {
                ajaxurl: 'https://vape.local/wp-admin/admin-ajax.php',
                nonce: 'vim-nonce',
                preview_action: 'oyiso_vim_preview',
                apply_action: 'oyiso_vim_apply',
            };
            window.eval(imageMatchBridge);
            window.eval(variationInlineScript);
        }
    );

    await flush();

    const doc = env.window.document;
    const rows = doc.querySelectorAll('.woocommerce_variation');
    assert.equal(rows.length, 3);
    assert.equal(rows[0].classList.contains('oyiso-vi-enhanced'), true);

    // 1. Custom attribute dropdown: syncs native <select>, supports search (> 8 options) & Escape/Enter
    const nativeSelect1 = rows[0].querySelector('select[name="attribute_pa_flavors[0]"]');
    const trigger1 = rows[0].querySelector('.oyiso-vi-select-trigger');
    assert.equal(nativeSelect1.classList.contains('oyiso-vi-native-select'), true);
    assert.equal(trigger1.querySelector('.oyiso-vi-select-label').textContent, 'Cola Ice');

    let nativeChangeFired = 0;
    env.$(nativeSelect1).on('change', () => { nativeChangeFired += 1; });

    trigger1.click();
    await flush();
    const popover = doc.querySelector('.oyiso-vi-popover');
    assert.ok(popover, 'clicking attribute trigger opens portaled Oyiso popover');
    const searchInput = popover.querySelector('.oyiso-vi-popover-search-input');
    assert.ok(searchInput, 'shows search input when attribute has > 8 options');
    env.$(searchInput).val('mango').trigger('input');
    const filteredOptions = popover.querySelectorAll('.oyiso-vi-popover-option');
    assert.equal(filteredOptions.length, 1);
    assert.equal(filteredOptions[0].textContent.trim(), 'Mango Ice');
    filteredOptions[0].click();
    await flush();
    assert.equal(nativeSelect1.value, 'mango-ice');
    assert.equal(nativeChangeFired, 1, 'selecting custom option fires native select change');
    assert.equal(trigger1.querySelector('.oyiso-vi-select-label').textContent, 'Mango Ice');
    assert.equal(doc.querySelector('.oyiso-vi-popover'), null, 'popover closes after selection');

    // 2. Sort grip icon + order popover (no browser window.prompt), Edit chevron + Expand/Close sync
    const sort1 = rows[0].querySelector('h3 > .sort');
    assert.ok(sort1.querySelector('svg'), 'sort handle renders grip SVG');
    sort1.click();
    await flush();
    const orderPop = doc.querySelector('.oyiso-vi-order-popover');
    assert.ok(orderPop, 'clicking sort handle opens order popover instead of window.prompt');
    const orderInput = orderPop.querySelector('.oyiso-vi-order-input');
    env.$(orderInput).val('4');
    orderPop.querySelector('.oyiso-vi-order-apply').click();
    await flush();
    assert.equal(rows[0].querySelector('.variation_menu_order').value, '4');
    assert.equal(saveVariationsCalls, 1, 'applying sort order triggers WC save_variations');

    assert.ok(rows[0].querySelector('a.edit_variation.edit .oyiso-vi-edit-chevron'), 'edit link gets rotating chevron');
    doc.querySelector('.expand_all').click();
    assert.equal(rows[0].classList.contains('open'), true);
    doc.querySelector('.close_all').click();
    assert.equal(rows[0].classList.contains('closed'), true);

    // 3. Multi-select checkboxes + full-bleed hit zone (never triggers h3 expand) + Shift+Click range + master indeterminate/select-all + clear
    const bulkBar = doc.querySelector('.oyiso-vi-bulk-bar');
    assert.ok(bulkBar && !bulkBar.hidden, 'bulk bar is mounted and visible when rows exist');
    const masterCheck = bulkBar.querySelector('.oyiso-vi-select-all');
    const rowChecks = Array.from(rows).map(r => r.querySelector('.oyiso-vi-row-checkbox'));
    const rowCheckZones = Array.from(rows).map(r => r.querySelector('.oyiso-vi-row-check'));
    assert.equal(masterCheck.getAttribute('aria-checked'), 'false');

    let h3ClickCount = 0;
    env.$(rows[0].querySelector('h3')).on('click', () => { h3ClickCount += 1; });

    // Clicking the expanded outer hit zone toggles selection without bubbling to h3
    rowCheckZones[0].click();
    assert.equal(h3ClickCount, 0, 'clicking checkbox hit zone must not bubble to h3 and expand variation');
    assert.equal(rows[0].classList.contains('is-vi-selected'), true);
    assert.equal(masterCheck.getAttribute('aria-checked'), 'mixed');
    assert.equal(bulkBar.classList.contains('is-active'), true);
    assert.match(bulkBar.querySelector('.oyiso-vi-bulk-count').textContent, /1 \/ 3/);

    // Shift+Click row 3 selects rows 1..3
    rowChecks[2].dispatchEvent(new env.window.MouseEvent('click', { bubbles: true, shiftKey: true }));
    assert.equal(masterCheck.getAttribute('aria-checked'), 'true');
    assert.equal(rows[1].classList.contains('is-vi-selected'), true);
    assert.equal(rows[2].classList.contains('is-vi-selected'), true);

    // Clear selection & re-select first two rows
    bulkBar.querySelector('.oyiso-vi-bulk-clear').click();
    assert.equal(masterCheck.getAttribute('aria-checked'), 'false');
    rowChecks[0].click();
    rowChecks[1].click();

    // 4. Batch price (regular + sale) respects per-variation save queue order
    const bulkReg = bulkBar.querySelector('.oyiso-vi-bulk-price[data-bulk-price="regular_price"]');
    const bulkSale = bulkBar.querySelector('.oyiso-vi-bulk-price[data-bulk-price="sale_price"]');
    env.$(bulkReg).val('30');
    env.$(bulkSale).val('24');
    bulkBar.querySelector('.oyiso-vi-bulk-apply-price').click();
    await flush();
    assert.equal(env.requests.length, 2, 'starts regular_price saves for both selected rows first');
    env.requests.slice(0, 2).forEach(req => req.reply({ success: true, data: {} }));
    await flush();
    assert.equal(env.requests.length, 4, 'queues sale_price saves immediately after regular_price finishes');
    env.requests.slice(2, 4).forEach(req => req.reply({ success: true, data: {} }));
    await flush();
    assert.equal(rows[0].querySelector('.oyiso-vi-price[data-field="regular_price"]').value, '30');
    assert.equal(rows[1].querySelector('.oyiso-vi-price[data-field="sale_price"]').value, '24');
    assert.equal(bulkBar.classList.contains('is-busy'), false);

    // 5. Batch stock status & batch enabled/disabled & batch clear cover
    bulkBar.querySelector('.oyiso-vi-bulk-stock').click();
    await flush();
    doc.querySelectorAll('.oyiso-vi-popover-option')[1].click(); // 设为无货
    await flush();
    assert.equal(env.requests.length, 6);
    env.requests.slice(4).forEach(req => req.reply({ success: true, data: {} }));
    await flush();
    assert.equal(rows[0].querySelector('.oyiso-vi-stock-btn').getAttribute('data-status'), 'outofstock');
    assert.equal(rows[1].querySelector('.oyiso-vi-stock-btn').getAttribute('data-status'), 'outofstock');

    bulkBar.querySelector('.oyiso-vi-bulk-enabled').click();
    await flush();
    doc.querySelectorAll('.oyiso-vi-popover-option')[1].click(); // 批量禁用
    await flush();
    assert.equal(env.requests.length, 8);
    env.requests.slice(6).forEach(req => req.reply({ success: true, data: {} }));
    await flush();
    assert.equal(rows[0].querySelector('.oyiso-vi-enabled-btn').getAttribute('data-status'), '0');
    assert.equal(rows[1].querySelector('.oyiso-vi-enabled-btn').getAttribute('data-status'), '0');

    // 5b. Batch set cover opens scoped ImageMatchModal (only showing selected variation IDs 401 & 402)
    bulkBar.querySelector('.oyiso-vi-bulk-cover').click();
    await flush();
    doc.querySelectorAll('.oyiso-vi-popover-option')[0].click(); // 批量设置封面
    await flush();
    const vimModal = doc.querySelector('#oyiso-vim-modal');
    assert.ok(vimModal, 'bulk set cover opens ImageMatchModal');
    assert.match(vimModal.querySelector('.oyiso-wc-modal-title').textContent, /匹配变体封面 \(2\)/);
    assert.equal(env.requests.length, 9);
    env.requests[8].reply({
        success: true,
        data: {
            attribute: 'pa_flavors',
            attributes: [{ id: 'pa_flavors', label: 'Flavors' }],
            gallery: [{ id: 701, filename: 'cola-ice.webp', url: 'https://example.com/cola-ice.webp' }],
            rows: [
                { id: 401, label: 'Cola Ice', value: 'Cola Ice', separator_invalid: false, current_image_id: 0, current_image_url: '', current_gallery_ids: [], candidates: [{ id: 701, filename: 'cola-ice.webp', url: 'https://example.com/cola-ice.webp', ambiguous: false }], suggested_image_id: 701 },
                { id: 402, label: 'Lemon Lime', value: 'Lemon Lime', separator_invalid: false, current_image_id: 0, current_image_url: '', current_gallery_ids: [], candidates: [], suggested_image_id: 0 },
                { id: 403, label: 'Love 66', value: 'Love 66', separator_invalid: false, current_image_id: 0, current_image_url: '', current_gallery_ids: [], candidates: [], suggested_image_id: 0 },
            ],
        },
    });
    await flush();
    const vimRows = vimModal.querySelectorAll('tbody tr');
    assert.equal(vimRows.length, 2, 'ImageMatchModal filters rows to the 2 selected variations');
    assert.doesNotMatch(vimModal.textContent, /Love 66/);
    vimModal.querySelector('.oyiso-wc-modal-close').click();
    await flush();

    // 5c. Batch clear cover
    bulkBar.querySelector('.oyiso-vi-bulk-cover').click();
    await flush();
    doc.querySelectorAll('.oyiso-vi-popover-option')[1].click(); // 批量清除封面
    await flush();
    assert.equal(env.requests.length, 11);
    env.requests.slice(9).forEach(req => req.reply({ success: true, data: {} }));
    await flush();
    assert.equal(rows[0].querySelector('.oyiso-vi-thumb').classList.contains('oyiso-vi-thumb-has-image'), false);

    // 6. Batch delete via unified React WcAlertDialog (`window.oyisoWcModals.confirm`)
    bulkBar.querySelector('.oyiso-vi-bulk-delete').click();
    await flush();
    const alertPopup = doc.querySelector('.oyiso-wc-modal-alert');
    assert.ok(alertPopup, 'batch delete opens unified React WcAlertDialog');
    assert.match(alertPopup.textContent, /删除 2 个变体/);
    alertPopup.querySelector('.oyiso-wc-btn--danger').click();
    await flush();
    assert.equal(env.requests.length, 12);
    const bulkDelParams = new URLSearchParams(env.requests[11].options.data);
    assert.equal(bulkDelParams.get('action'), 'woocommerce_remove_variations');
    assert.deepEqual(bulkDelParams.getAll('variation_ids[]'), ['401', '402']);
    env.requests[11].reply('');
    await flush();
    assert.equal(doc.querySelectorAll('.woocommerce_variation').length, 1);
    assert.equal(doc.querySelector('.woocommerce_variations').getAttribute('data-total'), '1');

    // 7. Single-row Remove icon button also uses unified WcAlertDialog
    const remainingRemove = doc.querySelector('.woocommerce_variation a.remove_variation.delete');
    assert.ok(remainingRemove.querySelector('svg'), 'remove link renders trash SVG');
    remainingRemove.click();
    await flush();
    const singleAlert = doc.querySelector('.oyiso-wc-modal-alert');
    assert.ok(singleAlert, 'single-row remove uses unified React WcAlertDialog');
    assert.match(singleAlert.textContent, /#403/);
    singleAlert.querySelector('.oyiso-wc-btn--danger').click();
    await flush();
    assert.equal(env.requests.length, 13);
    const singleDelParams = new URLSearchParams(env.requests[12].options.data);
    assert.equal(singleDelParams.get('action'), 'woocommerce_remove_variations');
    assert.deepEqual(singleDelParams.getAll('variation_ids[]'), ['403']);
    env.requests[12].reply('');
    await flush();
    assert.equal(doc.querySelectorAll('.woocommerce_variation').length, 0);
    assert.equal(bulkBar.hidden, true, 'bulk bar hides automatically when no variations remain');
});

test('VariationSplitModal displays product names in structured queue and shows immediate stopping feedback', async t => {
    const env = createEnv(
        t,
        `<div class="wrap">` +
        `<select id="bulk-action-selector-top"><option value="oyiso_split_variations" selected>拆分</option></select>` +
        `<input type="submit" id="doaction" value="应用">` +
        `<table><tbody id="the-list">` +
        `<tr><th class="check-column"><input type="checkbox" value="501" checked></th><td><a class="row-title">Hifancy Dream 45K</a></td></tr>` +
        `<tr><th class="check-column"><input type="checkbox" value="502" checked></th><td><a class="row-title">Vapsolo Triple 30K</a></td></tr>` +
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

    env.$('#doaction').trigger('click');
    await flush();
    const modal = env.window.document.querySelector('#oyiso-split-modal');
    assert.ok(modal);
    const queueItems = modal.querySelectorAll('.oyiso-wc-split-queue-item');
    assert.equal(queueItems.length, 2);
    assert.match(queueItems[0].textContent, /Vapsolo Triple 30K/);
    assert.match(queueItems[0].textContent, /#502/);
    assert.match(queueItems[1].textContent, /Hifancy Dream 45K/);
    assert.equal(modal.querySelector('.oyiso-wc-split-progress-card'), null, 'hides empty 0% progress bar before start');

    modal.querySelector('.oyiso-wc-btn--primary').click();
    await flush();
    assert.ok(modal.querySelector('.oyiso-wc-split-progress-card'), 'shows progress card once running');
    assert.equal(env.requests.length, 1);

    const stopBtn = modal.querySelector('.oyiso-wc-btn--danger-ghost');
    stopBtn.click();
    await flush();
    assert.equal(stopBtn.disabled, true);
    assert.match(stopBtn.textContent, /正在停止/);

    env.requests[0].reply({ success: true, data: { message: '完成 1 个', errors: ['部分变体缺少价格'] } });
    await flush();
    assert.equal(env.requests.length, 1, 'stops before dispatching second product');
    assert.match(modal.textContent, /已手动停止/);
    assert.match(modal.textContent, /部分变体缺少价格/);
});

test('variation-inline toolbar exposes global & selected SKU/cover tools and mounts cleanly when sku_batch is enabled alone', async t => {
    const rowHtml = (id, loop) => (
        `<div class="woocommerce_variation wc-metabox closed">`
        + `<h3><strong>#${id}</strong><input type="hidden" class="variable_post_id" name="variable_post_id[${loop}]" value="${id}" /></h3>`
        + `<div class="woocommerce_variable_attributes">`
        + `<input type="hidden" class="upload_image_id" value="0" />`
        + `<input type="text" name="variable_regular_price[${loop}]" value="69" />`
        + `<input type="text" name="variable_sale_price[${loop}]" value="" />`
        + `<select name="variable_stock_status[${loop}]"><option value="instock" selected>In stock</option></select>`
        + `<input type="checkbox" name="variable_enabled[${loop}]" checked />`
        + `<input type="text" name="variable_sku[${loop}]" value="" />`
        + `</div></div>`
    );

    const env = createEnv(
        t,
        `<form id="post"><input id="post_ID" value="21912" /><input id="_sku" value="HIFANCY-45K" />`
        + `<div id="woocommerce-product-data"><div id="variable_product_options"><div class="woocommerce_variations">`
        + rowHtml(601, 0) + rowHtml(602, 1) + rowHtml(603, 2)
        + `</div></div></div></form>`,
        window => {
            window.oyisoVIConfig = {
                ajaxurl: 'https://vape.local/wp-admin/admin-ajax.php',
                action: 'oyiso_vi_save',
                generate_sku_action: 'oyiso_wc_variation_inline_generate_sku',
                clear_covers_action: 'oyiso_wc_variation_bulk_clear_covers',
                nonce: 'vi-nonce',
                wc_decimal_sep: '.',
                placeholder_img_src: 'https://example.com/placeholder.png',
                enable_inline: true,
                enable_sku_batch: true,
            };
            window.eval(variationInlineScript);
        }
    );

    await flush();
    const doc = env.window.document;
    const bulkBar = doc.querySelector('.oyiso-vi-bulk-bar');
    const globalGroup = bulkBar.querySelector('.oyiso-vi-bulk-global');
    assert.equal(globalGroup.hidden, false, 'global SKU & cover tools visible when 0 rows selected');

    // 1. Global SKU -> 生成全部 SKU opens SkuConfirmModal without variation_ids filter (and starts with zero highlighted items)
    globalGroup.querySelector('.oyiso-vi-bulk-sku-global').click();
    await flush();
    assert.equal(doc.querySelectorAll('.oyiso-vi-popover-option.is-highlighted').length, 0, 'opening menu does not highlight first item by default');
    doc.querySelectorAll('.oyiso-vi-popover-option')[0].click();
    await flush();
    assert.ok(doc.querySelector('#oyiso-vi-sku-modal'));
    assert.equal(env.requests.length, 1);
    assert.equal(new URLSearchParams(env.requests[0].options.data).get('variation_ids'), null);
    env.requests[0].reply({ success: true, data: { message: '将生成 3 个，跳过 0 个', results: [{ variation_id: 601, sku: 'HIFANCY-45K-A', attrs: ['A'] }] } });
    await flush();
    doc.querySelector('#oyiso-vi-sku-modal .oyiso-wc-modal-close').click();
    await flush();

    // 2. Selecting 2 rows hides global group and shows selected SKU dropdown passing variation_ids
    const checks = doc.querySelectorAll('.oyiso-vi-row-checkbox');
    checks[0].click();
    checks[2].click();
    assert.equal(globalGroup.hidden, true);
    assert.equal(bulkBar.querySelector('.oyiso-vi-bulk-actions').hidden, false);

    bulkBar.querySelector('.oyiso-vi-bulk-sku-selected').click();
    await flush();
    doc.querySelectorAll('.oyiso-vi-popover-option')[0].click(); // 生成所选 SKU
    await flush();
    assert.equal(env.requests.length, 2);
    const scopedPreviewParams = new URLSearchParams(env.requests[1].options.data);
    assert.equal(scopedPreviewParams.get('variation_ids'), JSON.stringify([601, 603]));
    env.requests[1].reply({
        success: true,
        data: {
            message: '将生成 2 个，跳过 0 个',
            results: [
                { variation_id: 601, sku: 'HIFANCY-45K-A', attrs: ['A'] },
                { variation_id: 603, sku: 'HIFANCY-45K-C', attrs: ['C'] },
            ],
        },
    });
    await flush();
    doc.querySelector('#oyiso-vi-sku-modal .oyiso-wc-btn--primary').click();
    await flush();
    assert.equal(env.requests.length, 3);
    const scopedSubmitParams = new URLSearchParams(env.requests[2].options.data);
    assert.equal(scopedSubmitParams.get('variation_ids'), JSON.stringify([601, 603]));
    env.requests[2].reply({
        success: true,
        data: {
            message: 'SKU 生成完成：成功 2 个，跳过 0 个',
            results: [
                { variation_id: 601, sku: 'HIFANCY-45K-A' },
                { variation_id: 603, sku: 'HIFANCY-45K-C' },
            ],
        },
    });
    await flush();
    assert.equal(doc.querySelector('input[name="variable_sku[0]"]').value, 'HIFANCY-45K-A');
    assert.equal(doc.querySelector('input[name="variable_sku[2]"]').value, 'HIFANCY-45K-C');

    // 3. Standalone sku_batch mode (enable_inline: false, enable_sku_batch: true) mounts global toolbar cleanly
    const envBatchOnly = createEnv(
        t,
        `<form id="post"><input id="post_ID" value="21912" /><div id="woocommerce-product-data"><div id="variable_product_options"><div class="woocommerce_variations">`
        + rowHtml(701, 0)
        + `</div></div></div></form>`,
        window => {
            window.oyisoVIConfig = {
                ajaxurl: 'https://vape.local/wp-admin/admin-ajax.php',
                action: 'oyiso_vi_save',
                generate_sku_action: 'oyiso_wc_variation_inline_generate_sku',
                clear_covers_action: 'oyiso_wc_variation_bulk_clear_covers',
                nonce: 'vi-nonce',
                enable_inline: false,
                enable_sku_batch: true,
            };
            window.eval(variationInlineScript);
        }
    );
    await flush();
    const soloBar = envBatchOnly.window.document.querySelector('.oyiso-vi-bulk-bar');
    assert.ok(soloBar && !soloBar.hidden, 'bulk bar mounts when only sku_batch is enabled');
    assert.equal(soloBar.querySelector('.oyiso-vi-bulk-left').hidden, true);
    assert.equal(soloBar.querySelector('.oyiso-vi-bulk-title').hidden, false);
    assert.equal(soloBar.querySelector('.oyiso-vi-bulk-global').hidden, false);

    // 4. PHP variation-inline no longer injects into native WC Bulk actions dropdown
    const inlinePhp = fs.readFileSync(path.join(repo, 'src/plugin-extensions/woocommerce-variation-inline/index.php'), 'utf8');
    assert.doesNotMatch(inlinePhp, /woocommerce_variable_product_bulk_edit_actions/);
    assert.doesNotMatch(inlinePhp, /<optgroup label="橘子猫头">/);
});

test('WP Admin Bar update check modal uses standalone transitions, unified chrome, and mobile bottom sheet', () => {
    const initPhp = fs.readFileSync(path.join(repo, 'src/_init.php'), 'utf8');
    assert.match(initPhp, /\.oyiso-admin-update-modal-backdrop\s*\{[\s\S]*?background:\s*var\(--oyiso-modal-backdrop,\s*rgba\(0,\s*0,\s*0,\s*0\.36\)\);/);
    assert.doesNotMatch(initPhp, /backdrop-filter\s*:/i);
    assert.doesNotMatch(initPhp, /window\.oyisoModalMotion/, 'admin bar modal must not depend on settings-only oyisoModalMotion');
    assert.match(initPhp, /border-radius:\s*12px 12px 0 0;/);
    assert.match(initPhp, /oyiso-admin-update-modal__handle/);
    assert.match(initPhp, /data-oyiso-update-recheck/);
    assert.match(initPhp, /0 0 0 3px var\(--oyiso-upd-ring\)/);
    assert.match(initPhp, /#oyiso-admin-update-modal a\.oyiso-admin-update-btn--primary:visited[\s\S]*?color:\s*#ffffff\s*!important;/, 'primary link button must stay white under WP Admin and storefront link rules');
    assert.match(initPhp, /\.oyiso-admin-update-modal__card\s*\{[^}]*border:\s*0;[^}]*background:\s*transparent;/, 'admin bar update modal must render flat content without a nested outer card box');
});

test('ImageMatchModal and WcAlertDialog preserve counts, titles, and danger styling throughout exit transitions', async t => {
    const env = createEnv(
        t,
        `<form id="post">
            <input id="post_ID" value="21912" />
            <input id="product_image_gallery" value="701,702" />
            <div id="woocommerce-product-data">
                <div id="variable_product_options">
                    <div class="toolbar toolbar-variations-defaults">
                        <div class="variations-defaults"></div>
                        <div class="toolbar-buttons"></div>
                    </div>
                    <div class="woocommerce_variations"></div>
                </div>
            </div>
        </form>`,
        window => {
            window.oyisoVimConfig = {
                ajaxurl: 'https://vape.local/wp-admin/admin-ajax.php',
                preview_action: 'oyiso_vim_preview',
                apply_action: 'oyiso_vim_apply',
                nonce: 'vim-nonce',
            };
            window.eval(imageMatchBridge);
        }
    );
    const doc = env.window.document;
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

    // 1. Open scoped ImageMatchModal with 2 variations & 2 gallery images
    env.window.oyisoWcModals.openImageMatch({
        config: env.window.oyisoVimConfig,
        variationIds: [401, 402],
        bridge: {
            getProductId: () => 21912,
            getGalleryIds: () => [701, 702],
            isNativeCoverChanged: () => false,
            hasActiveInlineEdit: () => false,
            lockEditor: () => {},
            syncCover: () => {},
        },
    });
    await flush();
    assert.equal(env.requests.length, 1);
    env.requests[0].reply({
        success: true,
        data: {
            attribute: 'pa_flavors',
            attributes: [{ id: 'pa_flavors', label: 'Flavors' }],
            gallery: [
                { id: 701, filename: 'cola-ice.webp', url: 'https://example.com/cola-ice.webp' },
                { id: 702, filename: 'lemon-lime.webp', url: 'https://example.com/lemon-lime.webp' },
            ],
            rows: [
                { id: 401, label: 'Cola Ice', value: 'Cola Ice', separator_invalid: false, current_image_id: 0, current_image_url: '', current_gallery_ids: [], candidates: [{ id: 701, filename: 'cola-ice.webp', url: 'https://example.com/cola-ice.webp', ambiguous: false }], suggested_image_id: 701 },
                { id: 402, label: 'Lemon Lime', value: 'Lemon Lime', separator_invalid: false, current_image_id: 0, current_image_url: '', current_gallery_ids: [], candidates: [{ id: 702, filename: 'lemon-lime.webp', url: 'https://example.com/lemon-lime.webp', ambiguous: false }], suggested_image_id: 702 },
            ],
        },
    });
    await flush();

    const vimPopup = doc.querySelector('#oyiso-vim-modal');
    assert.ok(vimPopup);
    assert.equal(vimPopup.querySelector('.oyiso-wc-modal-title').textContent.trim(), '匹配变体封面 (2)');
    assert.equal(vimPopup.querySelector('[data-source-tab="gallery"]').textContent.trim(), '产品画廊 (2)');

    // Hold exit animation and trigger close: counts & title must NOT vanish mid-exit
    const finishVimExit = holdExitAnimation(vimPopup);
    vimPopup.querySelector('.oyiso-wc-modal-close').click();
    await flush();

    assert.ok(doc.querySelector('#oyiso-vim-modal'), 'popup stays mounted during exit transition');
    assert.equal(vimPopup.hasAttribute('data-ending-style'), true);
    assert.equal(
        vimPopup.querySelector('.oyiso-wc-modal-title').textContent.trim(),
        '匹配变体封面 (2)',
        'scoped variation count stays frozen during exit transition'
    );
    assert.equal(
        vimPopup.querySelector('[data-source-tab="gallery"]').textContent.trim(),
        '产品画廊 (2)',
        'gallery image count stays frozen during exit transition'
    );

    finishVimExit();
    await flush();
    await new Promise(resolve => setTimeout(resolve, 10));
    assert.equal(doc.querySelector('#oyiso-vim-modal'), null, 'popup unmounts once exit animation completes');

    // 2. Open WcAlertDialog confirm host and hold exit animation: title, description, and danger button stay intact
    const confirmPromise = env.window.oyisoWcModals.confirm({
        title: '清除全部封面？',
        description: '将移除全部 12 个变体的封面图片。',
        confirmLabel: '确认清除',
        danger: true,
    });
    await flush();
    const alertPopup = doc.querySelector('.oyiso-wc-modal-alert');
    assert.ok(alertPopup);
    const finishAlertExit = holdExitAnimation(alertPopup);
    alertPopup.querySelector('.oyiso-wc-btn--danger').click();
    await flush();

    assert.equal(await confirmPromise, true);
    assert.ok(doc.querySelector('.oyiso-wc-modal-alert'), 'alert dialog stays mounted during exit transition');
    assert.equal(alertPopup.querySelector('.oyiso-wc-modal-title').textContent.trim(), '清除全部封面？');
    assert.equal(alertPopup.querySelector('.oyiso-wc-modal-desc').textContent.trim(), '将移除全部 12 个变体的封面图片。');
    assert.ok(alertPopup.querySelector('.oyiso-wc-btn--danger'), 'danger button styling stays intact during exit');
    assert.equal(alertPopup.querySelector('.oyiso-wc-btn--danger').textContent.trim(), '确认清除');

    finishAlertExit();
    await flush();
    await new Promise(resolve => setTimeout(resolve, 10));
    assert.equal(doc.querySelector('.oyiso-wc-modal-alert'), null, 'alert dialog unmounts after exit animation');
});

test('VariationSplitModal loads split preview, auto-expands first product, skips ineligible items, and displays SKU conflict & already-split badges', async t => {
    const env = createEnv(
        t,
        `<div class="wrap">
            <select id="bulk-action-selector-top"><option value="oyiso_split_variations">拆分变体为单品</option></select>
            <input type="submit" id="doaction" value="Apply" />
            <table><tbody id="the-list">
                <tr><th class="check-column"><input type="checkbox" value="501" checked /></th><td><a class="row-title">Simple Tee</a></td></tr>
                <tr><th class="check-column"><input type="checkbox" value="502" checked /></th><td><a class="row-title">Hifancy Dream 45K</a></td></tr>
            </tbody></table>
        </div>`,
        window => {
            window.oyisoSplitConfig = {
                ajaxurl: 'https://vape.local/wp-admin/admin-ajax.php',
                action: 'oyiso_wc_variation_split',
                previewAction: 'oyiso_wc_variation_split_preview',
                nonce: 'split-preview-nonce',
                bulkActionKey: 'oyiso_split_variations',
            };
            window.eval(splitBridge);
        }
    );

    const doc = env.window.document;
    doc.querySelector('#bulk-action-selector-top').value = 'oyiso_split_variations';
    doc.querySelector('#doaction').click();
    await flush();

    // Opens in lg size and immediately sends read-only preview request for reversed selection [502, 501]
    const popup = doc.querySelector('#oyiso-split-modal');
    assert.ok(popup);
    assert.equal(popup.classList.contains('oyiso-wc-modal-popup--lg'), true);
    assert.equal(env.requests.length, 1);
    const previewParams = new URLSearchParams(env.requests[0].options.data);
    assert.equal(previewParams.get('action'), 'oyiso_wc_variation_split_preview');
    assert.deepEqual(JSON.parse(previewParams.get('product_ids')), [502, 501]);

    const startBtn = popup.querySelector('.oyiso-wc-btn--primary');
    assert.equal(startBtn.disabled, true, 'disables start button while preview loads');

    env.requests[0].reply({
        success: true,
        data: {
            config: {
                naming_rule: '{parent} {attr}',
                new_product_status: 'draft',
                original_product_action: 'keep',
                copy_sku: true,
                copy_price: true,
                copy_image: true,
            },
            permission_error: '',
            summary: {
                total_products: 2,
                eligible_products: 1,
                skipped_products: 1,
                create_variations: 2,
                skip_variations: 1,
            },
            products: [
                {
                    id: 502,
                    name: 'Hifancy Dream 45K',
                    eligible: true,
                    reason: '',
                    create_count: 2,
                    skip_count: 1,
                    variations: [
                        {
                            id: 901,
                            name: 'Hifancy Dream 45K Black Dragon Ice',
                            sku: 'HIFANCY-BDI',
                            sku_conflict: true,
                            regular_price: '69,00 zł',
                            sale_price: '59,00 zł',
                            status: 'draft',
                            status_forced_draft: false,
                            image_url: 'https://example.com/bdi.webp',
                            already_split: false,
                            existing_product_id: 0,
                        },
                        {
                            id: 902,
                            name: 'Hifancy Dream 45K Cola Ice',
                            sku: 'HIFANCY-CI',
                            sku_conflict: false,
                            regular_price: '69,00 zł',
                            sale_price: '',
                            status: 'draft',
                            status_forced_draft: false,
                            image_url: '',
                            already_split: true,
                            existing_product_id: 777,
                        },
                        {
                            id: 903,
                            name: 'Hifancy Dream 45K Lemon Lime',
                            sku: 'HIFANCY-LL',
                            sku_conflict: false,
                            regular_price: '69,00 zł',
                            sale_price: '',
                            status: 'draft',
                            status_forced_draft: false,
                            image_url: '',
                            already_split: false,
                            existing_product_id: 0,
                        },
                    ],
                },
                {
                    id: 501,
                    name: 'Simple Tee',
                    eligible: false,
                    reason: '非可变产品',
                    create_count: 0,
                    skip_count: 0,
                    variations: [],
                },
            ],
        },
    });
    await flush();

    // Summary strip, config pills, and auto-expanded preview list render accurately
    assert.match(popup.querySelector('[data-split-preview-summary]').textContent, /预计新建\s*2\s*个单品/);
    assert.match(popup.querySelector('[data-split-preview-summary]').textContent, /跳过 1 个已拆分/);
    assert.match(popup.querySelector('[data-split-preview-summary]').textContent, /1 个不可拆分/);
    assert.match(popup.querySelector('[data-split-preview-summary]').textContent, /保留原商品/);
    const subRows = popup.querySelectorAll('[data-split-preview-list="502"] .oyiso-wc-split-subrow');
    assert.equal(subRows.length, 3);
    assert.match(subRows[0].textContent, /Hifancy Dream 45K Black Dragon Ice/);
    assert.match(subRows[0].textContent, /HIFANCY-BDI/);
    assert.match(subRows[0].textContent, /SKU 冲突将加后缀/);
    assert.match(subRows[1].textContent, /已拆分 #777/);
    assert.equal(subRows[1].classList.contains('is-already-split'), true);
    assert.equal(popup.querySelector('[data-split-item="502"]').classList.contains('is-expanded'), true);
    assert.match(popup.querySelector('[data-split-item="501"]').textContent, /非可变产品/);
    assert.equal(popup.querySelector('.oyiso-wc-btn--primary').textContent.trim(), '开始拆分 (2)');

    // Manual variation selection: unchecking #903 updates tri-state checkbox, summary, badge & CTA
    const productCheckbox = popup.querySelector('[data-split-item="502"] .oyiso-wc-split-check-wrap [role="checkbox"]');
    assert.equal(productCheckbox.getAttribute('aria-checked'), 'true');
    subRows[2].click();
    await flush();
    assert.equal(subRows[2].classList.contains('is-unchecked'), true);
    assert.equal(productCheckbox.getAttribute('aria-checked'), 'mixed', 'product checkbox turns indeterminate for partial selection');
    assert.match(popup.querySelector('[data-split-preview-summary]').textContent, /已选\s*1\s*\/\s*2\s*个单品/);
    assert.match(popup.querySelector('[data-split-item="502"] .oyiso-wc-split-count-badge').textContent, /已选 1 \/ 2/);
    assert.equal(popup.querySelector('.oyiso-wc-btn--primary').textContent.trim(), '开始拆分 (1)');

    // Unchecking #901 too disables start button with clear prompt
    subRows[0].click();
    await flush();
    assert.equal(popup.querySelector('.oyiso-wc-btn--primary').disabled, true);
    assert.equal(popup.querySelector('.oyiso-wc-btn--primary').textContent.trim(), '请选择变体');

    // Re-check #901 only and start -> sends variation_ids=[901] and skips ineligible #501
    subRows[0].click();
    await flush();
    assert.equal(popup.querySelector('.oyiso-wc-btn--primary').disabled, false);
    assert.equal(popup.querySelector('.oyiso-wc-btn--primary').textContent.trim(), '开始拆分 (1)');

    popup.querySelector('.oyiso-wc-btn--primary').click();
    await flush();
    assert.equal(env.requests.length, 2, 'only dispatches split AJAX for eligible variable product');
    const splitParams = new URLSearchParams(env.requests[1].options.data);
    assert.equal(splitParams.get('action'), 'oyiso_wc_variation_split');
    assert.equal(splitParams.get('product_id'), '502');
    assert.deepEqual(JSON.parse(splitParams.get('variation_ids')), [901], 'passes only user-selected variation IDs');
    assert.equal(popup.querySelector('[data-split-item="502"]').classList.contains('is-expanded'), false, 'collapses preview drawer while running');

    env.requests[1].reply({
        success: true,
        data: { message: '产品「Hifancy Dream 45K」拆分完成：成功 1 个，跳过 1 个，失败 0 个', created_ids: [801], errors: [] },
    });
    await flush();
    assert.equal(env.requests.length, 2, 'skips #501 without sending a failing AJAX request');
    assert.match(popup.querySelector('[data-split-item="501"]').textContent, /非可变产品，已跳过/);
    assert.match(popup.textContent, /全部完成/);
});

test('ImageMatch bridge hides duplicate top button when variation inline is active while keeping toolbar entry callable', async t => {
    const env = createEnv(
        t,
        `<input id="post_ID" value="88" />` +
        `<div id="product_images_container"><ul class="product_images"><li class="image" data-attachment_id="701"></li></ul></div>` +
        `<div id="variable_product_options">` +
        `<div class="toolbar-top"><button type="button" class="button add_variation_manually">添加</button></div>` +
        `<div class="woocommerce_variation"><input class="variable_post_id" value="201" /><input class="upload_image_id" value="0" /></div></div>`,
        window => {
            window.oyisoVariationImageMatch = {
                ajaxurl: 'https://vape.local/wp-admin/admin-ajax.php',
                nonce: 'vim-nonce',
                preview_action: 'vim_preview',
                apply_action: 'vim_apply',
                hideStandaloneButton: true,
            };
            window.eval(imageMatchBridge);
        }
    );

    await flush();
    assert.equal(env.window.document.querySelector('.oyiso-vim-launch'), null, 'standalone top button stays hidden when variation inline toolbar is active');
    assert.equal(typeof env.window.oyisoOpenVariationImageMatch, 'function', 'toolbar bridge API remains exposed');
    assert.equal(env.window.oyisoOpenVariationImageMatch(), true);
    await flush();
    assert.ok(env.window.document.querySelector('#oyiso-vim-modal'), 'opening via inline toolbar bridge still renders ImageMatchModal');
});
