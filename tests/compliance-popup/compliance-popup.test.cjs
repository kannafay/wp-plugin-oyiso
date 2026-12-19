const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { JSDOM } = require('jsdom');

const root = path.resolve(__dirname, '../..');
const wpRoot = process.env.OYISO_WORDPRESS_ROOT || path.resolve(root, '../../..');
const complianceJs = fs.readFileSync(path.join(root, 'src/plugin-extensions/compliance-popup/assets/compliance-popup.js'), 'utf8');
const complianceCss = fs.readFileSync(path.join(root, 'src/plugin-extensions/compliance-popup/assets/compliance-popup.css'), 'utf8');
const compliancePhp = fs.readFileSync(path.join(root, 'src/plugin-extensions/compliance-popup/index.php'), 'utf8');
const settingsScript = fs.readFileSync(path.join(root, 'src/admin/assets/settings-view.js'), 'utf8');
const reactScripts = ['vendor/react.min.js', 'vendor/react-dom.min.js', 'vendor/react-jsx-runtime.min.js', 'escape-html.min.js', 'element.min.js']
    .map(file => {
        const source = fs.readFileSync(path.join(wpRoot, 'wp-includes/js/dist', file), 'utf8');
        return file === 'vendor/react-jsx-runtime.min.js' ? source + '\nwindow.ReactJSXRuntime = ReactJSXRuntime;' : source;
    });

function createFrontendDom(t, { config = {}, userAgent = 'Mozilla/5.0 Chrome/130.0', cookies = [] } = {}) {
    const dom = new JSDOM(`<!doctype html><html><body>
        <button id="reopen-cookie" type="button" data-oyiso-cookie-reopen>Cookie Settings</button>
        <div id="oyiso-compliance-root" class="oyiso-compliance-root" data-oyiso-compliance-root data-nosnippet>
            <dialog id="oyiso-compliance-age-dialog" class="oyiso-compliance-dialog oyiso-compliance-dialog--age" data-oyiso-compliance-age data-template="default" data-theme="light" tabindex="-1">
                <div class="oyiso-compliance-dialog__content" data-oyiso-age-main>
                    <button type="button" data-oyiso-age-deny>Under 18</button>
                    <button type="button" data-oyiso-age-confirm>I am 18+</button>
                </div>
                <div class="oyiso-compliance-dialog__content" data-oyiso-age-denied hidden>
                    <button type="button" data-oyiso-age-retry>Go Back</button>
                </div>
            </dialog>
            <div id="oyiso-compliance-cookie-dialog" class="oyiso-compliance-dialog oyiso-compliance-surface oyiso-compliance-surface--card" data-oyiso-compliance-cookie data-layout="card" hidden>
                <button type="button" data-oyiso-cookie-reject>Reject</button>
                <button type="button" data-oyiso-cookie-accept>Accept</button>
            </div>
        </div>
    </body></html>`, {
        url: 'http://vape.local/shop/',
        runScripts: 'outside-only',
        pretendToBeVisual: true,
        userAgent,
    });
    t.after(() => dom.window.close());

    const { window } = dom;
    const { document } = window;
    Object.defineProperty(window.navigator, 'userAgent', { value: userAgent, configurable: true });
    window.matchMedia = () => ({ matches: true });
    for (const item of cookies) document.cookie = item;

    const ageDialog = document.querySelector('[data-oyiso-compliance-age]');
    ageDialog.showModal = function showModal() {
        this.open = true;
        this.setAttribute('open', '');
        this.querySelector('button')?.focus();
    };
    ageDialog.close = function close() { this.open = false; this.removeAttribute('open'); };

    window.oyisoCompliancePopup = {
        ageEnabled: true,
        cookieEnabled: true,
        cookieLayout: 'card',
        ageRememberDays: 30,
        cookieRememberDays: 180,
        denyUrl: '',
        seoAllowBots: true,
        ageCookieName: 'oyiso_age_verified',
        consentCookieName: 'oyiso_cookie_consent',
        secure: false,
        ...config,
    };

    vm.runInContext(complianceJs, dom.getInternalVMContext(), { filename: 'compliance-popup.js' });
    if (document.readyState === 'loading') {
        document.dispatchEvent(new window.Event('DOMContentLoaded'));
    }
    return { window, document, ageDialog, cookieEl: document.querySelector('[data-oyiso-compliance-cookie]') };
}

test('age gate blocks Escape, sequences into cookie consent after verification, stores consent, and supports reopen', t => {
    const { window, document, ageDialog, cookieEl } = createFrontendDom(t);
    const events = [];
    window.addEventListener('oyiso:compliance', e => events.push({ type: e.detail.type, status: e.detail.status }));

    // Age gate opens first; cookie consent waits until age is verified.
    assert.equal(ageDialog.open, true);
    assert.equal(document.documentElement.classList.contains('oyiso-compliance-open'), true);
    assert.equal(cookieEl.hidden, true);
    assert.equal(window.oyisoCompliance.getAgeStatus(), 'pending');

    // Escape (cancel event) must be prevented on mandatory age gate.
    const cancelEv = new window.Event('cancel', { cancelable: true });
    ageDialog.dispatchEvent(cancelEv);
    assert.equal(cancelEv.defaultPrevented, true);
    assert.equal(ageDialog.open, true);

    // Confirming age stores cookie, closes age gate, and reveals cookie consent.
    ageDialog.querySelector('[data-oyiso-age-confirm]').click();
    assert.equal(ageDialog.open, false);
    assert.equal(document.documentElement.classList.contains('oyiso-compliance-open'), false);
    assert.match(document.cookie, /oyiso_age_verified=1/);
    assert.equal(window.oyisoCompliance.getAgeStatus(), 'verified');
    assert.equal(cookieEl.hidden, false);

    // Accepting cookies stores consent and closes cookie surface.
    cookieEl.querySelector('[data-oyiso-cookie-accept]').click();
    assert.equal(cookieEl.hidden, true);
    assert.match(document.cookie, /oyiso_cookie_consent=accepted/);
    assert.equal(window.oyisoCompliance.getCookieConsent(), 'accepted');
    assert.deepEqual(events, [
        { type: 'age', status: 'verified' },
        { type: 'cookie', status: 'accepted' },
    ]);

    // Reopen trigger opens cookie consent again and allows changing choice to rejected.
    document.getElementById('reopen-cookie').click();
    assert.equal(cookieEl.hidden, false);
    cookieEl.querySelector('[data-oyiso-cookie-reject]').click();
    assert.equal(cookieEl.hidden, true);
    assert.match(document.cookie, /oyiso_cookie_consent=rejected/);
    assert.equal(window.oyisoCompliance.getCookieConsent(), 'rejected');
});

test('age gate inline deny fallback switches to restricted view and supports retry when denyUrl is empty', t => {
    const { document, ageDialog } = createFrontendDom(t, { config: { cookieEnabled: false, denyUrl: '' } });
    const mainPane = ageDialog.querySelector('[data-oyiso-age-main]');
    const deniedPane = ageDialog.querySelector('[data-oyiso-age-denied]');

    assert.equal(ageDialog.open, true);
    assert.equal(document.activeElement, ageDialog, 'dialog container takes initial focus instead of pre-selecting the deny button');
    assert.equal(mainPane.hidden, false);
    assert.equal(deniedPane.hidden, true);

    ageDialog.querySelector('[data-oyiso-age-deny]').click();
    assert.equal(mainPane.hidden, true);
    assert.equal(deniedPane.hidden, false);
    assert.equal(ageDialog.open, true);

    ageDialog.querySelector('[data-oyiso-age-retry]').click();
    assert.equal(mainPane.hidden, false);
    assert.equal(deniedPane.hidden, true);
});

test('returning visitors and SEO crawlers bypass popups cleanly', t => {
    const returning = createFrontendDom(t, { cookies: ['oyiso_age_verified=1', 'oyiso_cookie_consent=accepted'] });
    assert.equal(returning.ageDialog.open, false);
    assert.equal(returning.cookieEl.hidden, true);

    const bot = createFrontendDom(t, { userAgent: 'Mozilla/5.0 (compatible; Googlebot/2.1; +http://www.google.com/bot.html)' });
    assert.equal(bot.ageDialog.open, false);
    assert.equal(bot.cookieEl.hidden, true);
});

test('admin CompliancePopupPreviewWidget syncs age interpolation, cookie mode, dark theme, and scoped channel', async t => {
    const schema = {
        version: '2.0.0',
        menu: [{ id: 'shop', title: '店铺管理', pages: [{ id: 'shop/storefront-display', title: '前台展示' }] }],
        fields: [
            {
                key: 'oyiso-setting-age',
                id: 'age_minimum',
                name: 'oyiso[oyiso_compliance_popup_options][age_minimum]',
                type: 'number',
                title: '法定最低年龄',
                value: 18,
                default: 18,
            },
            {
                key: 'oyiso-setting-tpl',
                id: 'template',
                name: 'oyiso[oyiso_compliance_popup_options][template]',
                type: 'widget',
                widget: 'compliance-popup-template',
                title: '弹窗模板',
                value: 'default',
                default: 'default',
                widget_data: { default: 'default', theme: 'light', accent: '#18181b', channel: 'compliance' },
            },
            {
                key: 'oyiso-setting-accent',
                id: 'accent',
                name: 'oyiso[oyiso_compliance_popup_options][accent]',
                type: 'widget',
                widget: 'compliance-popup-accent',
                title: '强调色',
                value: '#18181b',
                default: '#18181b',
                widget_data: { default: '#18181b', channel: 'compliance' },
            },
            {
                key: 'oyiso-setting-preview',
                type: 'widget',
                widget: 'compliance-popup-preview',
                title: '实时预览',
                widget_data: {
                    settingsRoot: 'oyiso[oyiso_compliance_popup_options]',
                    channel: 'compliance',
                    templates: ['default', 'minimal', 'soft', 'sheet', 'editorial', 'banner', 'outline', 'compact'],
                    wpPrivacyUrl: 'http://vape.local/privacy-policy/',
                    defaults: {
                        age_minimum: 18,
                        age_title: 'Age Verification',
                        age_message: 'You must be {age}+ to enter.',
                        age_confirm_button: 'I am {age}+',
                        age_deny_button: 'Under {age}',
                        cookie_layout: 'card',
                        cookie_title: 'We use cookies',
                        cookie_message: 'Cookie notice',
                        cookie_accept_button: 'Accept All',
                        cookie_reject_button: 'Reject Non-Essential',
                        cookie_privacy_label: 'Privacy Policy',
                        template: 'default',
                        theme: 'light',
                        accent: '#18181b',
                    },
                    initial: {
                        age_enabled: true,
                        cookie_enabled: true,
                        age_minimum: 18,
                        template: 'default',
                        theme: 'light',
                        accent: '#18181b',
                    },
                },
            },
        ],
        tabs: [],
        overview: {},
    };

    const dom = new JSDOM(`
        <div class="oyiso-settings" data-unique="oyiso">
            <form id="oyiso-settings-form">
                <nav id="oyiso-settings-nav"></nav>
                <div id="oyiso-settings-app"></div>
                <main class="oyiso-settings-content">
                    <section class="oyiso-settings-section" data-section-id="shop/storefront-display">
                        <div data-setting-control="oyiso-setting-age"><input name="oyiso[oyiso_compliance_popup_options][age_minimum]" value="18" /></div>
                        <div data-setting-control="oyiso-setting-tpl"></div>
                        <div data-setting-control="oyiso-setting-accent"></div>
                        <div data-setting-control="oyiso-setting-preview"></div>
                    </section>
                </main>
            </form>
            <script type="application/json" id="oyiso-settings-schema">${JSON.stringify(schema)}</script>
        </div>
    `, { runScripts: 'outside-only', url: 'http://vape.local/#tab=shop/storefront-display', pretendToBeVisual: true });
    t.after(() => dom.window.close());

    const { window } = dom;
    const { document } = window;
    window.matchMedia = () => ({ matches: true });
    window.oyisoSettings = { endpoint: 'http://vape.local/wp-admin/admin-ajax.php', action: 'oyiso_save_settings', nonce: 'n1' };
    for (const src of reactScripts) window.eval(src);
    window.eval(settingsScript);
    await new Promise(r => setTimeout(r, 40));

    const stage = document.querySelector('[data-oyiso-compliance-live-preview]');
    assert.ok(stage, 'live compliance preview stage mounts');
    assert.equal(stage.getAttribute('data-oyiso-compliance-live-preview'), 'age');
    assert.equal(document.querySelector('[data-oyiso-compliance-live-primary]').textContent, 'I am 18+');

    // Updating age_minimum live updates {age} in preview
    const ageInput = document.querySelector('[name="oyiso[oyiso_compliance_popup_options][age_minimum]"]');
    ageInput.value = '21';
    ageInput.dispatchEvent(new window.Event('input', { bubbles: true }));
    await new Promise(r => setTimeout(r, 25));
    assert.equal(document.querySelector('[data-oyiso-compliance-live-primary]').textContent, 'I am 21+');

    // Checkout maintenance channel events must NOT mutate compliance preview
    document.dispatchEvent(new window.CustomEvent('oyiso-maintenance-theme-preview', { detail: 'dark' }));
    await new Promise(r => setTimeout(r, 20));
    assert.equal(stage.getAttribute('data-theme'), 'light');

    // Clicking Dark in compliance template widget switches compliance preview to dark
    document.querySelector('[data-theme-option="dark"]').click();
    await new Promise(r => setTimeout(r, 25));
    assert.equal(stage.getAttribute('data-theme'), 'dark');

    // Switching preview tab to Cookie shows cookie title & privacy policy link
    document.querySelector('[data-compliance-preview-tab="cookie"]').click();
    await new Promise(r => setTimeout(r, 25));
    assert.equal(document.querySelector('[data-oyiso-compliance-live-title]').textContent, 'We use cookies');
    assert.ok(stage.querySelector('.oyiso-compliance-cookie__policy a[href="http://vape.local/privacy-policy/"]'));
});

test('compliance-popup CSS & PHP enforce neutral 0.36 backdrop, 12px mobile bottom sheet, 8 templates, and data-nosnippet', () => {
    assert.match(complianceCss, /dialog\.oyiso-compliance-dialog::backdrop\s*\{\s*background:\s*rgba\(0,\s*0,\s*0,\s*0\.36\);/);
    assert.match(complianceCss, /\.oyiso-compliance-backdrop\s*\{[\s\S]*?rgba\(0,\s*0,\s*0,\s*0\.36\)/);
    assert.doesNotMatch(complianceCss, /backdrop-filter\s*:/i);
    assert.match(complianceCss, /border-radius:\s*12px 12px 0 0;/);
    for (const tpl of ['minimal', 'soft', 'sheet', 'editorial', 'banner', 'outline', 'compact']) {
        assert.match(complianceCss, new RegExp(`\\.oyiso-compliance-dialog\\[data-template="${tpl}"\\]`));
    }
    assert.match(complianceCss, /\.oyiso-compliance-dialog:focus\s*\{\s*outline:\s*none;\s*\}/);
    assert.match(compliancePhp, /data-nosnippet/);
    assert.match(compliancePhp, /tabindex="-1"/);
    assert.doesNotMatch(compliancePhp, /<h[12]\b/i, 'compliance markup must not inject H1/H2 headings that pollute page SEO outline');
});
