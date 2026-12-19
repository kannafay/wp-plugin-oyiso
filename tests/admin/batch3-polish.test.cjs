const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { JSDOM } = require('jsdom');

const root = path.resolve(__dirname, '../..');

test('coupon-tabs scope dialog focuses close button (not backdrop div) and sets aria-labelledby', t => {
    const script = fs.readFileSync(path.join(root, 'src/plugin-extensions/elementor-widgets/assets/js/coupon-tabs.js'), 'utf8');
    const dom = new JSDOM(`<!doctype html><html><body>
        <div data-oyiso-coupons>
            <button id="open-scope" type="button" data-coupon-scope="Applies to all items" data-coupon-code="SAVE10">Scope</button>
        </div>
    </body></html>`, { url: 'http://vape.local/', runScripts: 'outside-only', pretendToBeVisual: true });
    t.after(() => dom.window.close());
    const { window } = dom;
    const { document } = window;
    window.oyisoCouponsI18n = { scopeTitle: 'Scope', closeLabel: 'Close', copied: 'Copied' };
    vm.runInContext(script, dom.getInternalVMContext(), { filename: 'coupon-tabs.js' });

    document.getElementById('open-scope').click();
    const dialog = document.querySelector('[data-oyiso-scope-dialog]');
    assert.ok(dialog && !dialog.hidden);
    const panel = dialog.querySelector('.oyiso-scope-dialog__panel');
    assert.equal(panel.getAttribute('aria-labelledby'), 'oyiso-scope-dialog-title');
    assert.equal(document.activeElement, dialog.querySelector('button[data-coupon-scope-close]'), 'close button receives focus instead of backdrop div');
});

test('editor-switcher supports ArrowDown/ArrowUp/Escape keyboard navigation and restores focus', async t => {
    const script = fs.readFileSync(path.join(root, 'src/wp-optimize/gutenberg-editor/assets/editor-switcher.js'), 'utf8');
    const dom = new JSDOM(`<!doctype html><html><body>
        <div class="oyiso-es-wrap oyiso-es-wrap--classic" data-oyiso-editor-switcher="classic">
            <button id="es-caret" type="button" class="oyiso-es-caret" data-oyiso-es-menu-trigger="1" data-include-default="0">More</button>
        </div>
    </body></html>`, { url: 'http://vape.local/wp-admin/post-new.php?oyiso_editor=classic', runScripts: 'outside-only', pretendToBeVisual: true });
    t.after(() => dom.window.close());
    const { window } = dom;
    const { document } = window;
    window.requestAnimationFrame = cb => { cb(); return 1; };
    window.oyisoEditorSwitcher = {
        postId: 0,
        postType: 'post',
        effectiveMode: 'classic',
        defaultMode: 'oyiso',
        isOverride: true,
        adminPostUrl: 'http://vape.local/wp-admin/post.php',
        adminNewUrl: 'http://vape.local/wp-admin/post-new.php',
        switchUrls: {
            oyiso: 'http://vape.local/wp-admin/post-new.php',
            block: 'http://vape.local/wp-admin/post-new.php?oyiso_editor=block',
            classic: 'http://vape.local/wp-admin/post-new.php?oyiso_editor=classic',
        },
        settingsUrl: 'http://vape.local/wp-admin/plugins.php?page=oyiso',
    };
    vm.runInContext(script, dom.getInternalVMContext(), { filename: 'editor-switcher.js' });
    document.dispatchEvent(new window.Event('DOMContentLoaded'));

    const caret = document.getElementById('es-caret');
    caret.click();
    const items = Array.from(document.querySelectorAll('.oyiso-es-popover [role="menuitem"]'));
    assert.ok(items.length >= 2);
    assert.equal(document.activeElement, items[0], 'first menuitem focuses on open');

    document.dispatchEvent(new window.KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true }));
    assert.equal(document.activeElement, items[1], 'ArrowDown moves focus to next menuitem');

    document.dispatchEvent(new window.KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    assert.equal(document.activeElement, caret, 'Escape closes menu and restores focus to trigger');
});

test('checkout-form applies universal split-address class and blur formatting without mutating phone label', async t => {
    const script = fs.readFileSync(path.join(root, 'src/plugin-extensions/woocommerce-checkout-form/assets/checkout-form.js'), 'utf8');
    const dom = new JSDOM(`<!doctype html><html><body>
        <div class="woocommerce-billing-fields__field-wrapper">
            <p id="billing_country_field"><select id="billing_country"><option value="PL" selected>PL</option><option value="CZ">CZ</option><option value="AU">AU</option></select></p>
            <p id="billing_address_1_field"><label>Street <abbr class="required">*</abbr></label><input id="billing_address_1" placeholder="Street name" /></p>
            <p id="billing_address_2_field" class="form-row-wide"><input id="billing_address_2" /></p>
            <p id="billing_oyiso_house_number_field"><label>House number</label><input id="billing_oyiso_house_number" /></p>
            <p id="billing_postcode_field" class="form-row-wide"><input id="billing_postcode" /></p>
            <p id="billing_city_field" class="form-row-wide"><input id="billing_city" /></p>
            <p id="billing_phone_field"><label>Phone <span class="optional">(optional)</span></label><input id="billing_phone" /></p>
        </div>
    </body></html>`, { url: 'http://vape.local/checkout/', runScripts: 'outside-only', pretendToBeVisual: true });
    t.after(() => dom.window.close());
    const { window } = dom;
    const { document } = window;
    const $ = sel => {
        const els = typeof sel === 'function'
            ? (sel(), [])
            : typeof sel === 'string'
                ? Array.from(document.querySelectorAll(sel))
                : sel ? (Array.isArray(sel) ? sel : [sel]) : [];
        const api = {
            length: els.length,
            0: els[0],
            val(v) { if (v === undefined) return els[0]?.value ?? ''; els.forEach(e => { e.value = v; }); return api; },
            toggleClass(cls, force) { els.forEach(e => e.classList.toggle(cls, Boolean(force))); return api; },
            addClass(cls) { cls.split(/\s+/).filter(Boolean).forEach(c => els.forEach(e => e.classList.add(c))); return api; },
            removeClass(cls) { cls.split(/\s+/).filter(Boolean).forEach(c => els.forEach(e => e.classList.remove(c))); return api; },
            toggle(show) { els.forEach(e => { e.style.display = show ? '' : 'none'; }); return api; },
            find(sub) { return $(els.flatMap(e => Array.from(e.querySelectorAll(sub)))); },
            children(sub) { return $(els.flatMap(e => Array.from(e.children).filter(c => !sub || c.matches(sub)))); },
            closest(sub) { return $(els.map(e => e.closest(sub)).filter(Boolean)); },
            prop(k, v) { els.forEach(e => { e[k] = v; }); return api; },
            attr(k, v) { if (v === undefined) return els[0]?.getAttribute(k); els.forEach(e => e.setAttribute(k, v)); return api; },
            removeAttr(k) { els.forEach(e => e.removeAttribute(k)); return api; },
            html(v) { if (v === undefined) return els[0]?.innerHTML ?? ''; els.forEach(e => { e.innerHTML = v; }); return api; },
            append(html) { els.forEach(e => e.insertAdjacentHTML('beforeend', html)); return api; },
            remove() { els.forEach(e => e.remove()); return api; },
            is(other) { return els[0] && other[0] && els[0] === other[0]; },
            data(k, v) {
                const el = els[0];
                if (!el) return undefined;
                el._jqData = el._jqData || {};
                if (v === undefined) return el._jqData[k];
                el._jqData[k] = v;
                return api;
            },
            on(ev, selOrFn, fn) {
                const handler = typeof selOrFn === 'function' ? selOrFn : fn;
                const matchSel = typeof selOrFn === 'string' ? selOrFn : null;
                ev.split(/\s+/).forEach(name => {
                    els.forEach(e => e.addEventListener(name, evt => {
                        if (!matchSel || evt.target?.matches?.(matchSel)) handler.call(evt.target, evt);
                    }, true));
                });
                return api;
            },
            trigger(ev) { els.forEach(e => e.dispatchEvent(new window.Event(ev, { bubbles: true }))); return api; },
        };
        return api;
    };
    window.jQuery = $;
    window.oyisoCheckoutForm = {
        addressSplit: true,
        splitCountries: ['PL', 'CZ'],
        address1Required: true,
        phoneValidation: true,
        phoneRules: {
            AU: { d: '61', t: '0', min: 9, max: 9, ex: '+61 412 345 678' },
            PL: { d: '48', t: '', min: 9, max: 9, ex: '+48 512 345 678' },
        },
        postcodeValidation: true,
        postcodeRules: {
            PL: { f: 'pl', p: '^\\d{2}-\\d{3}$', ex: '00-001' },
            CZ: { f: 'cz', p: '^\\d{3} \\d{2}$', ex: '110 00' },
        },
    };
    vm.runInContext(script, dom.getInternalVMContext(), { filename: 'checkout-form.js' });
    await new Promise(resolve => setTimeout(resolve, 20));

    const wrapper = document.querySelector('.woocommerce-billing-fields__field-wrapper');
    const addr1Field = document.getElementById('billing_address_1_field');
    const addr2Field = document.getElementById('billing_address_2_field');
    const houseField = document.getElementById('billing_oyiso_house_number_field');
    assert.ok(wrapper.classList.contains('oyiso-cf-split-classic'), 'split address must mark Classic billing wrapper for PL');
    assert.ok(addr1Field.classList.contains('form-row-first'), 'Street field must pair on left (form-row-first)');
    assert.ok(houseField.classList.contains('form-row-last') && !houseField.classList.contains('oyiso-cf-hidden'), 'House number must pair on right (form-row-last)');
    assert.ok(addr2Field.classList.contains('form-row-wide') && !addr2Field.classList.contains('form-row-last'), 'address_2 must stay full-width untouched');

    const phoneLabel = () => document.querySelector('#billing_phone_field label').innerHTML;
    assert.match(phoneLabel(), /\(optional\)/, 'checkout-form must leave phone field label untouched');

    const postcode = document.getElementById('billing_postcode');
    postcode.value = '00001';
    postcode.dispatchEvent(new window.Event('blur', { bubbles: true }));
    assert.equal(postcode.value, '00-001', 'PL postcode blur should format 00001 to 00-001');

    const country = document.getElementById('billing_country');
    country.value = 'CZ';
    country.dispatchEvent(new window.Event('change', { bubbles: true }));
    postcode.value = '11000';
    postcode.dispatchEvent(new window.Event('blur', { bubbles: true }));
    assert.equal(postcode.value, '110 00', 'CZ postcode blur should format 11000 to 110 00');

    // Switching to AU (outside splitCountries) restores wide address_1 and hides house number
    country.value = 'AU';
    country.dispatchEvent(new window.Event('change', { bubbles: true }));
    assert.ok(addr1Field.classList.contains('form-row-wide') && !addr1Field.classList.contains('form-row-first'), 'Non-split country must restore wide address_1');
    assert.ok(houseField.classList.contains('oyiso-cf-hidden'), 'Non-split country must hide house number field');
    assert.equal(document.getElementById('billing_oyiso_house_number').disabled, true, 'Hidden house number input must be disabled');

    const phone = document.getElementById('billing_phone');
    phone.value = '0412 345 678';
    phone.dispatchEvent(new window.Event('blur', { bubbles: true }));
    assert.equal(phone.value, '+61412345678', 'AU phone blur should normalize to +61412345678');
    assert.match(phoneLabel(), /\(optional\)/, 'phone label remains untouched after country change');
});

test('Batch 3 CSS & PHP contracts: mobile sticky top, live-card exclusion, z-index & admin-default product table', () => {
    const postEditorCss = fs.readFileSync(path.join(root, 'src/wp-optimize/gutenberg-editor/assets/post-editor.css'), 'utf8');
    assert.match(postEditorCss, /@media screen and \(max-width: 600px\)\s*\{\s*\.oyiso-pe-sticky-head\s*\{\s*top:\s*0;/);

    const complianceCss = fs.readFileSync(path.join(root, 'src/plugin-extensions/compliance-popup/assets/compliance-popup.css'), 'utf8');
    assert.match(complianceCss, /\.oyiso-compliance-surface--card:not\(\.oyiso-compliance-live-card\)/);

    const settingsCss = fs.readFileSync(path.join(root, 'src/admin/assets/settings.css'), 'utf8');
    assert.match(settingsCss, /\.oyiso-settings-toasts\s*\{[\s\S]*?z-index:\s*170040;/);
    assert.match(settingsCss, /@container oyiso-overview \(max-width: 820px\)/);

    const initPhp = fs.readFileSync(path.join(root, 'src/_init.php'), 'utf8');
    assert.match(initPhp, /\.oyiso-admin-update-modal-backdrop\s*\{[\s\S]*?z-index:\s*170030;/);
    assert.match(initPhp, /isStandaloneProductTable/);

    const ptSettings = fs.readFileSync(path.join(root, 'src/plugin-extensions/woocommerce-product-table/settings.php'), 'utf8');
    assert.match(ptSettings, /'id'\s*=>\s*'access_mode',[\s\S]*?'default'\s*=>\s*'admin'/);
});
