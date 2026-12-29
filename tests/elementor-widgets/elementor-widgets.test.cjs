const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { JSDOM } = require('jsdom');

const rootDir = path.resolve(__dirname, '..', '..');
const tabsJsPath = path.join(rootDir, 'src', 'plugin-extensions', 'elementor-widgets', 'assets', 'js', 'coupon-tabs.js');
const lotteryJsPath = path.join(rootDir, 'src', 'plugin-extensions', 'elementor-widgets', 'assets', 'js', 'coupon-lottery.js');
const widgetsCssPath = path.join(rootDir, 'src', 'plugin-extensions', 'elementor-widgets', 'assets', 'css', 'elementor-widgets.css');
const widgetsIndexPhpPath = path.join(rootDir, 'src', 'plugin-extensions', 'elementor-widgets', 'index.php');
const widgetsSettingsPhpPath = path.join(rootDir, 'src', 'plugin-extensions', 'elementor-widgets', 'settings.php');
const couponDisplayPhpPath = path.join(rootDir, 'src', 'plugin-extensions', 'elementor-widgets', 'widgets', 'coupon-display.php');
const lotteryPhpPath = path.join(rootDir, 'src', 'plugin-extensions', 'elementor-widgets', 'coupon-lottery-module.php');
const checkoutFormJsPath = path.join(rootDir, 'src', 'plugin-extensions', 'woocommerce-checkout-form', 'assets', 'checkout-form.js');
const checkoutFormPhpPath = path.join(rootDir, 'src', 'plugin-extensions', 'woocommerce-checkout-form', 'index.php');

function runScript(dom, filePath) {
    const code = fs.readFileSync(filePath, 'utf8');
    vm.runInContext(code, dom.getInternalVMContext(), { filename: filePath });
}

test('coupon-tabs handles HTTP copy fallback, rapid double-clicks, scoped dialog, and close-timer race', async t => {
    const dom = new JSDOM(`<!doctype html><html><body>
        <button id="foreign-scope" type="button" data-coupon-scope="<b>evil</b>">Foreign</button>
        <div class="oyiso-coupons-theme-dark">
            <div class="oyiso-coupons" data-oyiso-coupons style="--oyiso-coupon-accent: #3858e9;">
                <div class="oyiso-coupons__tabs" role="tablist">
                    <button type="button" class="oyiso-coupons__tab is-active" data-coupon-tab="all" aria-selected="true">All</button>
                    <button type="button" class="oyiso-coupons__tab" data-coupon-tab="vip" aria-selected="false">VIP</button>
                </div>
                <div data-coupon-panel="all" class="is-active">
                    <div class="oyiso-coupon-card">
                        <button id="copy-btn" type="button" data-coupon-copy="SAVE20" data-copied-text="Copied!">Copy code</button>
                        <button id="scope-btn" type="button" data-coupon-scope="<p>Valid on pods</p>" data-coupon-code="SAVE20">Details</button>
                    </div>
                </div>
                <div data-coupon-panel="vip" hidden></div>
            </div>
        </div>
    </body></html>`, {
        url: 'http://vape.local/coupons/',
        runScripts: 'outside-only',
        pretendToBeVisual: true,
    });
    const { window } = dom;
    const { document } = window;
    t.after(() => window.close());

    Object.defineProperty(window, 'isSecureContext', { value: false, configurable: true });
    let execCopyCalls = 0;
    document.execCommand = cmd => {
        if (cmd === 'copy') {
            execCopyCalls += 1;
            return true;
        }
        return false;
    };
    window.oyisoCouponTabsI18n = { copied: 'Copied', scopeTitle: 'Usage details', closeLabel: 'Close', couponCodeLabel: 'Code' };

    runScript(dom, tabsJsPath);

    // 1. Foreign [data-coupon-scope] outside Oyiso widget is ignored
    document.getElementById('foreign-scope').click();
    assert.equal(document.querySelector('[data-oyiso-scope-dialog]'), null);

    // 2. HTTP clipboard fallback + rapid double-click restores original label (never sticks on "Copied!")
    const copyBtn = document.getElementById('copy-btn');
    copyBtn.click();
    await new Promise(r => setTimeout(r, 10));
    assert.equal(execCopyCalls, 1);
    assert.equal(copyBtn.textContent, 'Copied!');
    copyBtn.click();
    await new Promise(r => setTimeout(r, 10));
    assert.equal(execCopyCalls, 2);
    assert.equal(copyBtn.dataset.oyisoOriginalLabel, 'Copy code');

    // 3. Scope dialog close-timer race: reopening within 180ms cancels stale hide timeout
    const scopeBtn = document.getElementById('scope-btn');
    scopeBtn.click();
    const dialog = document.querySelector('[data-oyiso-scope-dialog]');
    assert.ok(dialog && !dialog.hidden);
    assert.ok(dialog.classList.contains('oyiso-coupons-theme-dark'));

    dialog.querySelector('[data-coupon-scope-close]').click();
    assert.ok(dialog.classList.contains('is-closing'));
    // Reopen before 180ms elapses
    scopeBtn.click();
    assert.equal(dialog.classList.contains('is-closing'), false);
    assert.equal(dialog.hidden, false);
    await new Promise(r => setTimeout(r, 220));
    assert.equal(dialog.hidden, false, 'stale close timer must not hide reopened scope dialog');

    // 4. ArrowRight switches coupon tabs with keyboard
    const allTab = document.querySelector('[data-coupon-tab="all"]');
    const vipTab = document.querySelector('[data-coupon-tab="vip"]');
    allTab.focus();
    allTab.dispatchEvent(new window.KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true }));
    assert.equal(vipTab.getAttribute('aria-selected'), 'true');
    assert.equal(document.activeElement, vipTab);
});

test('coupon-lottery prevents double draw-again race, handles Escape, and cancels stale close timer', async t => {
    const dom = new JSDOM(`<!doctype html><html><body>
        <div class="oyiso-coupon-lottery" data-oyiso-coupon-lottery data-payload="p" data-signature="s">
            <div data-lottery-status></div>
            <button type="button" data-lottery-draw>Draw</button>
            <div class="oyiso-scope-dialog oyiso-coupon-lottery__modal" data-lottery-result-modal hidden>
                <div class="oyiso-scope-dialog__panel">
                    <button type="button" data-lottery-close>Close</button>
                    <button type="button" data-lottery-draw-again>Draw again</button>
                </div>
            </div>
        </div>
    </body></html>`, {
        url: 'http://vape.local/coupons/',
        runScripts: 'outside-only',
        pretendToBeVisual: true,
    });
    const { window } = dom;
    const { document } = window;
    t.after(() => window.close());

    let fetchCount = 0;
    window.fetch = async () => {
        fetchCount += 1;
        return {
            json: async () => ({ success: false, data: { message: 'No draws left' } }),
        };
    };
    window.oyisoCouponLotteryI18n = {
        ajaxUrl: '/wp-admin/admin-ajax.php',
        nonce: 'n1',
        loadFailed: 'Load failed',
        drawAgain: 'Draw again',
        copy: 'Copy',
        copied: 'Copied',
    };

    runScript(dom, lotteryJsPath);

    const modal = document.querySelector('[data-lottery-result-modal]');
    const drawAgain = modal.querySelector('[data-lottery-draw-again]');
    modal.hidden = false;

    // Double-clicking Draw Again within 180ms only triggers ONE draw request
    drawAgain.click();
    drawAgain.click();
    assert.equal(drawAgain.disabled, true);
    await new Promise(r => setTimeout(r, 230));
    assert.equal(fetchCount, 1, 'duplicate Draw Again clicks must only send 1 AJAX request');

    // Escape closes open lottery modal
    modal.hidden = false;
    modal.classList.remove('is-closing');
    document.dispatchEvent(new window.KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    assert.ok(modal.classList.contains('is-closing'));
    await new Promise(r => setTimeout(r, 210));
    assert.equal(modal.hidden, true);
});

test('elementor-widgets CSS & PHP and checkout-form enforce z-index, dark scope dialog, focus rings, and classic compat', () => {
    const css = fs.readFileSync(widgetsCssPath, 'utf8');
    assert.match(css, /\.oyiso-scope-dialog\.oyiso-coupon-lottery__modal\s*\{[\s\S]*?z-index:\s*170010;/);
    assert.match(css, /\.oyiso-scope-dialog\[data-oyiso-scope-dialog\]\s*\{\s*z-index:\s*170015;/);
    assert.match(css, /\.oyiso-scope-dialog\.oyiso-coupons-theme-dark\s*\{\s*--oyiso-coupon-dark:\s*#eef4fb;\s*color-scheme:\s*dark;/);
    assert.doesNotMatch(css, /body\.oyiso-lottery-modal-open\s*\{[^}]*touch-action:\s*none/);
    assert.match(css, /@media \(prefers-reduced-motion:\s*reduce\)/);

    const lotteryPhp = fs.readFileSync(lotteryPhpPath, 'utf8');
    assert.match(lotteryPhp, /public static function handleRecords\(\): void[\s\S]{0,200}!class_exists\('WooCommerce'\)/);
    assert.match(lotteryPhp, /random_int\(0,\s*1000000\)/);
    assert.match(lotteryPhp, /\$max_steps\s*=\s*500;/);

    const checkoutFormPhp = fs.readFileSync(checkoutFormPhpPath, 'utf8');
    assert.match(checkoutFormPhp, /has_block\('woocommerce\/checkout'\)/);
    const checkoutFormJs = fs.readFileSync(checkoutFormJsPath, 'utf8');
    assert.match(checkoutFormJs, /oyiso-cf-split-classic/);
});

test('elementor-widgets supports per-widget toggle registry, scoped SVG IDs, dark fixes, and Info_Card polish', () => {
    const indexPhp = fs.readFileSync(widgetsIndexPhpPath, 'utf8');
    assert.match(indexPhp, /function oyiso_get_elementor_widget_registry\(/);
    assert.match(indexPhp, /'info_card'\s*=>\s*\[/);
    assert.match(indexPhp, /'coupon_display'\s*=>\s*\[/);
    assert.match(indexPhp, /'coupon_lottery'\s*=>\s*\[/);
    assert.match(indexPhp, /oyiso_is_elementor_widget_enabled\(\$key\)/);

    const settingsPhp = fs.readFileSync(widgetsSettingsPhpPath, 'utf8');
    assert.match(settingsPhp, /'id'\s*=>\s*'oyiso_elementor_widgets_options'/);
    assert.match(settingsPhp, /'type'\s*=>\s*'fieldset'/);
    assert.match(settingsPhp, /'class'\s*=>\s*'oyiso-switcher-grid'/);
    assert.match(settingsPhp, /'dependency'\s*=>\s*\['opt-elementor-widgets',\s*'==',\s*true\]/);

    const settingsCss = fs.readFileSync(path.join(rootDir, 'src/admin/assets/settings.css'), 'utf8');
    assert.match(settingsCss, /\.oyiso-switcher-grid[\s\S]*grid-template-columns:\s*repeat\(auto-fit,\s*minmax\(min\(180px,\s*100%\),\s*1fr\)\);/);

    const displayPhp = fs.readFileSync(couponDisplayPhpPath, 'utf8');
    assert.match(displayPhp, /preg_replace\('\/\\bid="\(oyiso-\[a-z0-9-\]\+\)"\/i'/);
    assert.match(displayPhp, /preg_replace\('\/url\\\(\#\(oyiso-\[a-z0-9-\]\+\)\\\)\/i'/);
    const defs = [...displayPhp.matchAll(/\bid="(oyiso-[a-z0-9-]+)"/gi)].map(m => m[1]);
    const refs = new Set([...displayPhp.matchAll(/url\(#(oyiso-[a-z0-9-]+)\)/gi)].map(m => m[1]));
    assert.ok(defs.length > 0, 'banner presets should define SVG gradients');
    assert.deepEqual(defs.filter(id => !refs.has(id)), [], 'all banner SVG defs must be referenced inline');

    const css = fs.readFileSync(widgetsCssPath, 'utf8');
    assert.equal((css.match(/url\(#oyiso-[a-z0-9-]+\)/gi) || []).length, 0, 'CSS must not hardcode unscoped SVG gradient URLs');
    assert.match(css, /\.oyiso-info-card__button:active\s*\{\s*transform:\s*scale\(0\.98\);/);
    assert.match(css, /\.oyiso-coupon-card__icon svg,\s*\.oyiso-coupon-card__icon i\s*\{/);
    assert.match(css, /\.oyiso-coupons-theme-dark\.oyiso-coupons-tabs-style-segmented \.oyiso-coupons \.oyiso-coupons__tab\.is-active \.oyiso-coupons__tab-count\s*\{/);
    assert.match(css, /body \.oyiso-coupons-theme-dark \.oyiso-coupons \.oyiso-coupon-card__description-toggle:hover\s*\{/);
    assert.match(css, /\.oyiso-coupon-lottery__badge\s*\{[\s\S]*?text-overflow:\s*ellipsis;/);
    assert.match(css, /\.oyiso-coupon-lottery__status-pill\s*\{[\s\S]*?text-overflow:\s*ellipsis;/);
});

test('coupon-lottery-editor normalizes repeater row models in place without overwriting Backbone.Collection', t => {
    const editorJsPath = path.join(rootDir, 'src', 'plugin-extensions', 'elementor-widgets', 'assets', 'js', 'coupon-lottery-editor.js');
    const dom = new JSDOM('<!doctype html><html><body></body></html>', {
        url: 'http://vape.local/wp-admin/post.php',
        runScripts: 'outside-only',
    });
    const { window } = dom;
    t.after(() => window.close());

    const makeModel = attrs => {
        const state = { ...attrs };
        return {
            get: k => state[k],
            set: patch => Object.assign(state, patch),
            toJSON: () => JSON.parse(JSON.stringify(state)),
        };
    };
    const makeCollection = rows => {
        const listeners = {};
        const models = rows.map(makeModel);
        return {
            _isCollection: true,
            models,
            each: fn => models.forEach(fn),
            on: (ev, fn) => { listeners[ev] = fn; },
            off: () => {},
            toJSON: () => models.map(m => m.toJSON()),
        };
    };

    const amountCollection = makeCollection([
        { mode: 'single', probability: { size: '120', unit: '%' }, value_amount: '15.26' },
    ]);
    const percentCollection = makeCollection([
        { mode: 'range', probability: { size: '0', unit: '%' }, start_percent: { size: '150', unit: '%' }, end_percent: { size: '10', unit: '%' } },
    ]);

    let settingsSetCalls = 0;
    const settingsAttrs = { amount_rules: amountCollection, percent_rules: percentCollection };
    const settingsModel = {
        get: k => settingsAttrs[k],
        set: patch => { settingsSetCalls += 1; Object.assign(settingsAttrs, patch); },
        on: () => {},
        off: () => {},
        toJSON: () => ({
            amount_rules: settingsAttrs.amount_rules.toJSON(),
            percent_rules: settingsAttrs.percent_rules.toJSON(),
        }),
    };
    const widgetModel = {
        get: k => (k === 'widgetType' ? 'oyiso_coupon_lottery' : (k === 'settings' ? settingsModel : null)),
    };

    let openHook = null;
    window.elementor = {
        hooks: { addAction: (name, fn) => { if (name === 'panel/open_editor/widget') openHook = fn; } },
        getCurrentElement: () => null,
    };
    window.jQuery = fn => { if (typeof fn === 'function') fn(); };
    window.jQuery.isPlainObject = v => Boolean(v && typeof v === 'object' && !Array.isArray(v));
    window.jQuery.extend = (_deep, target, src) => Object.assign(target, JSON.parse(JSON.stringify(src)));

    runScript(dom, editorJsPath);
    assert.equal(typeof openHook, 'function');
    openHook({}, widgetModel);

    assert.equal(settingsSetCalls, 0, 'must never overwrite Backbone.Collection properties via settingsModel.set()');
    assert.equal(settingsModel.get('amount_rules'), amountCollection, 'amount_rules remains the original Backbone.Collection');
    assert.equal(settingsModel.get('percent_rules'), percentCollection, 'percent_rules remains the original Backbone.Collection');
    assert.equal(amountCollection.models[0].get('value_amount'), 15.3);
    assert.equal(amountCollection.models[0].get('probability').size, 100);
    assert.equal(percentCollection.models[0].get('probability').size, 1);
    assert.equal(percentCollection.models[0].get('start_percent').size, 100);
});
