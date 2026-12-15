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
const lotteryPhpPath = path.join(rootDir, 'src', 'plugin-extensions', 'elementor-widgets', 'coupon-lottery-module.php');
const polandJsPath = path.join(rootDir, 'src', 'plugin-extensions', 'woocommerce-poland-checkout', 'assets', 'checkout.js');
const polandPhpPath = path.join(rootDir, 'src', 'plugin-extensions', 'woocommerce-poland-checkout', 'index.php');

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

test('elementor-widgets CSS & PHP and poland-checkout enforce z-index, dark scope dialog, focus rings, and classic compat', () => {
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

    const polandPhp = fs.readFileSync(polandPhpPath, 'utf8');
    assert.match(polandPhp, /if\s*\(has_block\('woocommerce\/checkout'\)\)/);
    const polandJs = fs.readFileSync(polandJsPath, 'utf8');
    assert.match(polandJs, /oyiso-original-placeholder/);
});
