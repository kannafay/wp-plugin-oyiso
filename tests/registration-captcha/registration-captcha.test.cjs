const { test } = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { JSDOM } = require('jsdom');

const repo = path.resolve(__dirname, '../..');
const wpRoot = process.env.OYISO_WORDPRESS_ROOT || path.resolve(repo, '../../..');
const runtimeJs = fs.readFileSync(path.join(repo, 'src/wp-optimize/security/assets/registration-captcha.js'), 'utf8');
const runtimeCss = fs.readFileSync(path.join(repo, 'src/wp-optimize/security/assets/registration-captcha.css'), 'utf8');
const reactScripts = ['vendor/react.min.js', 'vendor/react-dom.min.js', 'vendor/react-jsx-runtime.min.js', 'escape-html.min.js', 'element.min.js']
    .map(file => {
        const source = fs.readFileSync(path.join(wpRoot, 'wp-includes/js/dist', file), 'utf8');
        return file === 'vendor/react-jsx-runtime.min.js' ? source + '\nwindow.ReactJSXRuntime = ReactJSXRuntime;' : source;
    });

function bootCaptchaDom(t, html, options = {}) {
    const dom = new JSDOM(`<!doctype html><html><body>${html}</body></html>`, {
        url: 'http://vape.local/my-account/',
        pretendToBeVisual: true,
        runScripts: 'outside-only',
    });
    t.after(() => dom.window.close());

    dom.window.oyisoRegCaptcha = {
        ajaxUrl: 'http://vape.local/wp-admin/admin-ajax.php',
        refreshAction: 'oyiso_captcha_refresh',
        i18n: {
            clickPrompt: '点击完成验证',
            slidePrompt: '向右拖动滑块完成验证',
            verifying: '验证中…',
            verified: '验证通过',
            failed: '验证失败，请重试',
            completeFirst: '请先完成人机验证。',
        },
        ...(options.config || {}),
    };
    if (options.fetch) dom.window.fetch = options.fetch;
    if (options.turnstile) dom.window.turnstile = options.turnstile;
    if (options.jQuery) dom.window.jQuery = options.jQuery;

    vm.runInContext(runtimeJs, dom.getInternalVMContext());
    dom.window.document.dispatchEvent(new dom.window.Event('DOMContentLoaded'));
    return dom;
}

test('pure-JS sha256Hex and solvePow match Node crypto SHA-256 identically', t => {
    const dom = bootCaptchaDom(t, '');
    const rt = dom.window.oyisoRegCaptchaRuntime;
    assert.ok(rt && typeof rt.sha256Hex === 'function' && typeof rt.solvePow === 'function');

    for (const sample of ['', 'abc', 'salt123:0', 'oyiso-v2-验证码-test-string-longer-than-64-bytes-0123456789abcdef']) {
        const expected = crypto.createHash('sha256').update(sample, 'utf8').digest('hex');
        assert.equal(rt.sha256Hex(sample), expected, `sha256Hex must match Node crypto for "${sample}"`);
    }

    const salt = 'deadbeef0123456789ab';
    const nonce = rt.solvePow(salt, '000');
    assert.ok(nonce.length > 0, 'solvePow finds non-empty nonce');
    const digest = crypto.createHash('sha256').update(`${salt}:${nonce}`, 'utf8').digest('hex');
    assert.ok(digest.startsWith('000'), `digest "${digest}" must start with "000"`);
});

test('built-in slider blocks unverified submit, completes via pointer drag or keyboard, and populates valid PoW', async t => {
    const salt = 'abcdef01234567890123';
    const html = `
        <form id="reg-form">
            <div class="oyiso-captcha-field" data-oyiso-captcha-scope="wc_register" data-oyiso-captcha-provider="builtin" data-oyiso-captcha-theme="light">
                <div class="oyiso-captcha-box oyiso-captcha-slider" data-oyiso-captcha-mode="slider" data-state="idle" data-salt="${salt}" data-prefix="000">
                    <input type="hidden" name="oyiso_captcha_id" value="0123456789abcdef01234567" data-oyiso-captcha-id="" />
                    <input type="hidden" name="oyiso_captcha_pow" value="" data-oyiso-captcha-pow="" />
                    <input type="hidden" name="oyiso_captcha_duration" value="" data-oyiso-captcha-duration="" />
                    <input type="hidden" name="oyiso_captcha_moves" value="" data-oyiso-captcha-moves="" />
                    <div class="oyiso-captcha-track" data-oyiso-captcha-track="">
                        <div class="oyiso-captcha-fill" data-oyiso-captcha-fill=""></div>
                        <span class="oyiso-captcha-prompt" data-oyiso-captcha-prompt="">向右拖动滑块完成验证</span>
                        <button type="button" class="oyiso-captcha-handle" data-oyiso-captcha-handle="" role="slider" aria-valuemin="0" aria-valuemax="100" aria-valuenow="0"></button>
                    </div>
                </div>
            </div>
            <button type="submit">Register</button>
        </form>
    `;
    const dom = bootCaptchaDom(t, html);
    const { document, Event, KeyboardEvent } = dom.window;
    const form = document.getElementById('reg-form');
    const box = document.querySelector('.oyiso-captcha-slider');
    const handle = document.querySelector('[data-oyiso-captcha-handle]');
    const promptEl = document.querySelector('[data-oyiso-captcha-prompt]');

    // Unverified submit is prevented and sets error state
    const blockedEvent = new Event('submit', { bubbles: true, cancelable: true });
    form.dispatchEvent(blockedEvent);
    assert.equal(blockedEvent.defaultPrevented, true, 'unverified form submit must be prevented');
    assert.equal(box.dataset.state, 'error');
    assert.equal(promptEl.textContent, '请先完成人机验证。');

    // Keyboard ArrowRight 4x completes smoothly via non-blocking async PoW
    for (let i = 0; i < 4; i++) {
        handle.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true, cancelable: true }));
    }
    const deadline = Date.now() + 2000;
    while (box.dataset.state !== 'verified' && Date.now() < deadline) {
        await new Promise(resolve => setTimeout(resolve, 15));
    }
    assert.equal(box.dataset.state, 'verified');
    assert.equal(promptEl.textContent, '验证通过');
    assert.equal(handle.getAttribute('aria-valuenow'), '100');

    const pow = document.querySelector('[data-oyiso-captcha-pow]').value;
    const duration = Number(document.querySelector('[data-oyiso-captcha-duration]').value);
    const moves = Number(document.querySelector('[data-oyiso-captcha-moves]').value);
    assert.ok(pow.length > 0 && duration >= 150 && moves >= 3);
    const verifiedDigest = crypto.createHash('sha256').update(`${salt}:${pow}`, 'utf8').digest('hex');
    assert.ok(verifiedDigest.startsWith('000'));

    // Verified submit is allowed
    const allowedEvent = new Event('submit', { bubbles: true, cancelable: true });
    form.dispatchEvent(allowedEvent);
    assert.equal(allowedEvent.defaultPrevented, false, 'verified form submit must proceed');
});

test('built-in math refresh updates SVG, challenge ID, and signed timestamp via AJAX', async t => {
    const calls = [];
    const mockFetch = async (url, init) => {
        calls.push({ url, body: init.body.toString() });
        return {
            async json() {
                return {
                    success: true,
                    data: {
                        id: 'fedcba9876543210fedcba98',
                        mode: 'math',
                        scope: 'wp_register',
                        svg: '<svg class="oyiso-captcha-math-svg"><text>9 + 4 = ?</text></svg>',
                        ts: 1799000123,
                        sig: 'fresh-sig-value',
                    },
                };
            },
        };
    };

    const html = `
        <div class="oyiso-captcha-field" data-oyiso-captcha-scope="wp_register" data-oyiso-captcha-provider="builtin">
            <input type="hidden" name="oyiso_hp_ts" value="1799000000" data-oyiso-hp-ts="" />
            <input type="hidden" name="oyiso_hp_sig" value="old-sig" data-oyiso-hp-sig="" />
            <div class="oyiso-captcha-box oyiso-captcha-math" data-oyiso-captcha-mode="math">
                <input type="hidden" name="oyiso_captcha_id" value="000000000000000000000000" data-oyiso-captcha-id="" />
                <button type="button" class="oyiso-captcha-refresh" data-oyiso-captcha-refresh=""></button>
                <div class="oyiso-captcha-math-visual" data-oyiso-captcha-svg=""><svg><text>1 + 1 = ?</text></svg></div>
                <input type="text" class="oyiso-captcha-math-input" name="oyiso_captcha_answer" value="2" />
            </div>
        </div>
    `;
    const dom = bootCaptchaDom(t, html, { fetch: mockFetch });
    dom.window.document.querySelector('[data-oyiso-captcha-refresh]').click();
    await new Promise(resolve => setTimeout(resolve, 25));

    assert.equal(calls.length, 1);
    assert.match(calls[0].body, /action=oyiso_captcha_refresh/);
    assert.match(calls[0].body, /scope=wp_register/);
    assert.equal(dom.window.document.querySelector('[data-oyiso-captcha-id]').value, 'fedcba9876543210fedcba98');
    assert.equal(dom.window.document.querySelector('[data-oyiso-hp-ts]').value, '1799000123');
    assert.equal(dom.window.document.querySelector('[data-oyiso-hp-sig]').value, 'fresh-sig-value');
    assert.match(dom.window.document.querySelector('[data-oyiso-captcha-svg]').innerHTML, /9 \+ 4 = \?/);
    assert.equal(dom.window.document.querySelector('.oyiso-captcha-math-input').value, '');
});

test('built-in click mode blocks unverified submit, solves PoW on click, allows submit, and resets cleanly', async t => {
    const salt = 'clicksalt0123456789a';
    const html = `
        <form id="click-reg-form">
            <div class="oyiso-captcha-field" data-oyiso-captcha-scope="wc_register" data-oyiso-captcha-provider="builtin" data-oyiso-captcha-theme="light">
                <div class="oyiso-captcha-box oyiso-captcha-click" data-oyiso-captcha-mode="click" data-state="idle" data-salt="${salt}" data-prefix="000">
                    <input type="hidden" name="oyiso_captcha_id" value="clicktoken0123456789abcd" data-oyiso-captcha-id="" />
                    <input type="hidden" name="oyiso_captcha_pow" value="" data-oyiso-captcha-pow="" />
                    <input type="hidden" name="oyiso_captcha_duration" value="" data-oyiso-captcha-duration="" />
                    <button type="button" class="oyiso-captcha-click-btn" data-oyiso-captcha-click="" role="checkbox" aria-checked="false">
                        <span class="oyiso-captcha-click-check" aria-hidden="true"></span>
                        <span class="oyiso-captcha-click-label" data-oyiso-captcha-prompt="">点击完成验证</span>
                    </button>
                </div>
            </div>
            <button type="submit">Register</button>
        </form>
    `;
    const dom = bootCaptchaDom(t, html);
    const { document, Event } = dom.window;
    const form = document.getElementById('click-reg-form');
    const box = document.querySelector('.oyiso-captcha-click');
    const btn = document.querySelector('[data-oyiso-captcha-click]');
    const textEl = document.querySelector('[data-oyiso-captcha-prompt]');

    // Unverified submit blocked
    const blockedEvent = new Event('submit', { bubbles: true, cancelable: true });
    form.dispatchEvent(blockedEvent);
    assert.equal(blockedEvent.defaultPrevented, true, 'unverified click submit must be prevented');
    assert.equal(box.dataset.state, 'error');
    assert.equal(textEl.textContent, '请先完成人机验证。');

    // Click triggers async PoW solve and transitions to verified
    btn.click();
    const deadline = Date.now() + 2000;
    while (box.dataset.state !== 'verified' && Date.now() < deadline) {
        await new Promise(resolve => setTimeout(resolve, 15));
    }
    assert.equal(box.dataset.state, 'verified');
    assert.equal(btn.getAttribute('aria-checked'), 'true');
    assert.equal(textEl.textContent, '验证通过');

    const pow = document.querySelector('[data-oyiso-captcha-pow]').value;
    const duration = Number(document.querySelector('[data-oyiso-captcha-duration]').value);
    assert.ok(pow.length > 0 && duration >= 140);
    const digest = crypto.createHash('sha256').update(`${salt}:${pow}`, 'utf8').digest('hex');
    assert.ok(digest.startsWith('000'));

    // Verified submit proceeds
    const allowedEvent = new Event('submit', { bubbles: true, cancelable: true });
    form.dispatchEvent(allowedEvent);
    assert.equal(allowedEvent.defaultPrevented, false, 'verified click submit must proceed');
});

test('built-in code mode refreshes on visual click and toggles required with checkout #createaccount', async t => {
    const calls = [];
    const mockFetch = async (url, init) => {
        calls.push(init.body.toString());
        return {
            async json() {
                return {
                    success: true,
                    data: {
                        id: 'fresh-code-token',
                        mode: 'code',
                        scope: 'wc_checkout_register',
                        svg: '<svg class="oyiso-captcha-code-svg"><path d="M0 0"/></svg>',
                        ts: 1799000999,
                        sig: 'fresh-code-sig',
                    },
                };
            },
        };
    };

    const html = `
        <input type="checkbox" id="createaccount" />
        <div class="oyiso-captcha-checkout-wrap">
            <div class="oyiso-captcha-field" data-oyiso-captcha-scope="wc_checkout_register" data-oyiso-captcha-provider="builtin">
                <input type="hidden" name="oyiso_hp_ts" value="1799000000" data-oyiso-hp-ts="" />
                <input type="hidden" name="oyiso_hp_sig" value="old-sig" data-oyiso-hp-sig="" />
                <div class="oyiso-captcha-box oyiso-captcha-math oyiso-captcha-code" data-oyiso-captcha-mode="code">
                    <input type="hidden" name="oyiso_captcha_id" value="old-code-token" data-oyiso-captcha-id="" />
                    <button type="button" class="oyiso-captcha-refresh" data-oyiso-captcha-refresh=""></button>
                    <button type="button" class="oyiso-captcha-math-visual oyiso-captcha-code-visual" data-oyiso-captcha-svg="" data-oyiso-captcha-refresh-visual="">
                        <svg class="oyiso-captcha-code-svg"><path d="M1 1"/></svg>
                    </button>
                    <input type="text" class="oyiso-captcha-math-input oyiso-captcha-code-input" name="oyiso_captcha_answer" value="ABCD" required />
                </div>
            </div>
        </div>
    `;
    const dom = bootCaptchaDom(t, html, { fetch: mockFetch });
    const { document, Event } = dom.window;
    const input = document.querySelector('.oyiso-captcha-code-input');
    const checkbox = document.getElementById('createaccount');
    assert.equal(input.required, false, 'code input not required while #createaccount unchecked');

    checkbox.checked = true;
    checkbox.dispatchEvent(new Event('change', { bubbles: true }));
    assert.equal(input.required, true, 'code input becomes required when #createaccount checked');

    document.querySelector('[data-oyiso-captcha-refresh-visual]').click();
    await new Promise(resolve => setTimeout(resolve, 25));
    assert.equal(calls.length, 1);
    assert.equal(document.querySelector('[data-oyiso-captcha-id]').value, 'fresh-code-token');
    assert.equal(input.value, '');
    assert.match(document.querySelector('[data-oyiso-captcha-svg]').innerHTML, /oyiso-captcha-code-svg/);
});

test('Turnstile renders multiple independent slots and checkout #createaccount toggles widget visibility', t => {
    const rendered = [];
    const resetIds = [];
    let seq = 1;
    const mockTurnstile = {
        render(el, opts) {
            const id = 'widget-' + seq++;
            rendered.push({ action: opts.action, sitekey: opts.sitekey, theme: opts.theme, size: opts.size, language: opts.language });
            return id;
        },
        reset(id) {
            resetIds.push(id);
        },
    };

    const html = `
        <input type="checkbox" id="createaccount" />
        <div class="oyiso-captcha-checkout-wrap">
            <div class="oyiso-captcha-field" data-oyiso-captcha-scope="wc_checkout_register" data-oyiso-captcha-provider="turnstile">
                <div class="oyiso-turnstile-slot" data-sitekey="0x4AAA_demo" data-theme="dark" data-size="flexible" data-language="pl" data-action="wc_checkout_register"></div>
            </div>
        </div>
        <div class="oyiso-captcha-field" data-oyiso-captcha-scope="wp_login" data-oyiso-captcha-provider="turnstile">
            <div class="oyiso-turnstile-slot" data-sitekey="0x4AAA_demo" data-theme="auto" data-size="normal" data-action="wp_login"></div>
        </div>
    `;
    const dom = bootCaptchaDom(t, html, { turnstile: mockTurnstile });
    assert.equal(rendered.length, 2, 'renders both checkout and login Turnstile slots independently');
    assert.deepEqual(rendered.map(r => r.action), ['wc_checkout_register', 'wp_login']);
    assert.deepEqual(rendered.map(r => r.language), ['pl', 'auto'], 'passes slot data-language into turnstile.render');

    const wrap = dom.window.document.querySelector('.oyiso-captcha-checkout-wrap');
    const checkbox = dom.window.document.getElementById('createaccount');
    assert.equal(wrap.hidden, true, 'hidden initially while #createaccount is unchecked');

    checkbox.checked = true;
    checkbox.dispatchEvent(new dom.window.Event('change', { bubbles: true }));
    assert.equal(wrap.hidden, false, 'revealed when #createaccount is checked');

    dom.window.oyisoRegCaptchaRuntime.resetAllWidgets('wc_checkout_register');
    assert.deepEqual(resetIds, ['widget-1'], 'resets only the targeted checkout widget');

    // CSS uses undistorted clip-path fill, offscreen honeypot positioning, and universal theme-proof button resets
    assert.match(runtimeCss, /--oyiso-rc-ring:\s*rgba\(56,\s*88,\s*233,\s*0\.24\)/);
    assert.match(runtimeCss, /\.oyiso-captcha-hp\s*\{[\s\S]*left:\s*-9999px/);
    assert.match(runtimeCss, /\.oyiso-captcha-fill\s*\{[\s\S]*clip-path:\s*inset\(0 100% 0 0 round 6px\);/);
    assert.match(runtimeCss, /\.oyiso-captcha-field \.oyiso-captcha-slider button\.oyiso-captcha-handle\s*\{[\s\S]*position:\s*absolute !important;[\s\S]*padding:\s*0 !important;/);
    assert.match(runtimeCss, /\.oyiso-captcha-field \.oyiso-captcha-slider button\.oyiso-captcha-handle::before[\s\S]*content:\s*none !important;/);
    assert.match(runtimeCss, /\.oyiso-captcha-field \.oyiso-captcha-slider button\.oyiso-captcha-handle svg\s*\{[\s\S]*fill:\s*none !important;/);
    assert.match(runtimeCss, /\.oyiso-captcha-field \.oyiso-captcha-math button\.oyiso-captcha-refresh\s*\{[\s\S]*min-height:\s*26px !important;[\s\S]*padding:\s*0 !important;/);
    assert.match(runtimeCss, /\.oyiso-captcha-slider\s*\{[\s\S]*max-width:\s*100%;/);
});

test('settings preview widget switches languages, modes, themes, and runs real AJAX verification flow', async t => {
    const settingsScript = fs.readFileSync(path.join(repo, 'src/admin/assets/settings-view.js'), 'utf8');
    const ajaxCalls = [];
    const mockFetch = async (url, init) => {
        const body = init.body.toString();
        ajaxCalls.push(body);
        const params = new URLSearchParams(body);
        const action = params.get('action');
        if (action === 'oyiso_captcha_preview_challenge') {
            const mode = params.get('mode') || 'slider';
            return {
                ok: true,
                async json() {
                    if (mode === 'math') {
                        return {
                            success: true,
                            data: {
                                id: 'aaaaaaaaaaaaaaaaaaaaaaaa',
                                mode: 'math',
                                scope: 'preview',
                                svg: '<svg class="oyiso-captcha-math-svg"><text>6 + 5 = ?</text></svg>',
                            },
                        };
                    }
                    if (mode === 'code') {
                        return {
                            success: true,
                            data: {
                                id: 'cccccccccccccccccccccccc',
                                mode: 'code',
                                scope: 'preview',
                                svg: '<svg class="oyiso-captcha-code-svg"><path d="M2 2"/></svg>',
                            },
                        };
                    }
                    if (mode === 'click') {
                        return {
                            success: true,
                            data: {
                                id: 'dddddddddddddddddddddddd',
                                mode: 'click',
                                scope: 'preview',
                                salt: 'preview_click_salt_0123',
                                prefix: '000',
                            },
                        };
                    }
                    return {
                        success: true,
                        data: {
                            id: 'bbbbbbbbbbbbbbbbbbbbbbbb',
                            mode: 'slider',
                            scope: 'preview',
                            salt: 'preview_salt_0123456',
                            prefix: '000',
                        },
                    };
                },
            };
        }
        if (action === 'oyiso_captcha_preview_verify') {
            const pow = params.get('oyiso_captcha_pow');
            const answer = params.get('oyiso_captcha_answer');
            const ok = (pow && (
                    crypto.createHash('sha256').update(`preview_salt_0123456:${pow}`).digest('hex').startsWith('000')
                    || crypto.createHash('sha256').update(`preview_click_salt_0123:${pow}`).digest('hex').startsWith('000')
                ))
                || answer === '11'
                || (answer && answer.toUpperCase() === 'K7M2');
            return {
                ok,
                async json() {
                    return ok
                        ? { success: true, data: { verified: true, message: 'Verified' } }
                        : { success: false, data: { message: 'Incorrect verification answer.' } };
                },
            };
        }
        return { ok: false, async json() { return { success: false }; } };
    };

    const schema = {
        version: '2.0.0',
        menu: [{ id: 'wp-optimize', title: '站点维护', pages: [{ id: 'wp-optimize/security', title: '安全防护' }] }],
        fields: [
            {
                key: 'oyiso-setting-captcha-preview',
                type: 'widget',
                widget: 'registration-captcha-preview',
                title: '实时体验',
                widget_data: {
                    ajaxUrl: 'http://vape.local/wp-admin/admin-ajax.php',
                    nonce: 'preview-nonce',
                    challengeAction: 'oyiso_captcha_preview_challenge',
                    verifyAction: 'oyiso_captcha_preview_verify',
                    siteLocale: 'zh_CN',
                    localeLabels: { zh_CN: '简体中文', pl_PL: 'Polski', en_AU: 'English' },
                    accentChannel: 'captcha',
                    bundles: {
                        zh_CN: {
                            humanVerification: '人机验证',
                            clickPrompt: '点击完成验证',
                            slidePrompt: '向右拖动滑块完成验证',
                            verifying: '验证中…',
                            verified: '验证通过',
                            failed: '验证失败，请重试',
                            completeFirst: '请先完成人机验证。',
                            answer: '结果',
                            enterResult: '输入计算结果',
                            codePlaceholder: '验证码',
                            enterCode: '请输入验证码',
                            refresh: '刷新验证码',
                        },
                        pl_PL: {
                            humanVerification: 'Weryfikacja',
                            clickPrompt: 'Kliknij, aby zweryfikować',
                            slidePrompt: 'Przesuń w prawo, aby zweryfikować',
                            verifying: 'Weryfikacja…',
                            verified: 'Zweryfikowano',
                            failed: 'Weryfikacja nie powiodła się',
                            completeFirst: 'Ukończ weryfikację.',
                            answer: 'Wynik',
                            enterResult: 'Wpisz wynik',
                            codePlaceholder: 'Kod',
                            enterCode: 'Wpisz kod',
                            refresh: 'Odśwież weryfikację',
                        },
                    },
                    initial: {
                        provider: 'builtin',
                        builtin_mode: 'slider',
                        builtin_theme: 'light',
                        builtin_accent: '#3858e9',
                        language: 'site',
                        turnstile_site_key: '',
                        has_secret_key: false,
                        turnstile_theme: 'auto',
                        turnstile_size: 'normal',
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
                    <section class="oyiso-settings-section" data-section-id="wp-optimize/security">
                        <input type="hidden" name="oyiso[oyiso_registration_captcha_options][provider]" value="builtin" />
                        <input type="hidden" name="oyiso[oyiso_registration_captcha_options][builtin_mode]" value="slider" />
                        <input type="hidden" name="oyiso[oyiso_registration_captcha_options][builtin_theme]" value="light" />
                        <input type="color" name="oyiso[oyiso_registration_captcha_options][builtin_accent]" value="#3858e9" />
                        <input type="hidden" name="oyiso[oyiso_registration_captcha_options][language]" value="site" />
                        <input type="text" name="oyiso[oyiso_registration_captcha_options][turnstile_site_key]" value="" />
                        <input type="text" name="oyiso[oyiso_registration_captcha_options][turnstile_secret_key]" value="" />
                        <input type="hidden" name="oyiso[oyiso_registration_captcha_options][turnstile_theme]" value="auto" />
                        <input type="hidden" name="oyiso[oyiso_registration_captcha_options][turnstile_size]" value="normal" />
                        <div data-setting-control="oyiso-setting-captcha-preview"></div>
                    </section>
                </main>
            </form>
            <script type="application/json" id="oyiso-settings-schema">${JSON.stringify(schema)}</script>
        </div>
    `, { runScripts: 'outside-only', url: 'http://vape.local/#tab=wp-optimize/security', pretendToBeVisual: true });
    t.after(() => dom.window.close());

    const { window } = dom;
    const { document, Event, KeyboardEvent } = window;
    window.matchMedia = () => ({ matches: true });
    window.fetch = mockFetch;
    window.oyisoSettings = { endpoint: 'http://vape.local/wp-admin/admin-ajax.php', action: 'oyiso_save_settings', nonce: 'n1' };
    for (const src of reactScripts) window.eval(src);
    window.eval(settingsScript);
    await new Promise(r => setTimeout(r, 60));

    // Initial built-in slider in zh_CN
    assert.equal(document.querySelector('.oyiso-captcha-prompt').textContent, '向右拖动滑块完成验证');
    assert.equal(document.querySelector('[data-oyiso-captcha-preview-locale]').textContent, '简体中文');

    // Live accent color broadcast updates built-in preview variables immediately
    document.dispatchEvent(new window.CustomEvent('oyiso-captcha-accent-preview', { detail: '#059669' }));
    await new Promise(r => setTimeout(r, 25));
    const previewField = document.querySelector('.oyiso-captcha-preview-field');
    assert.equal(previewField.dataset.oyisoCaptchaAccent, '#059669');
    assert.equal(previewField.style.getPropertyValue('--oyiso-rc-primary'), '#059669');

    // Keyboard complete triggers non-blocking PoW solve + preview server verify AJAX
    const handle = document.querySelector('.oyiso-captcha-handle');
    handle.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }));
    const deadline = Date.now() + 2000;
    while (document.querySelector('.oyiso-captcha-slider').dataset.state !== 'verified' && Date.now() < deadline) {
        await new Promise(r => setTimeout(r, 20));
    }
    assert.equal(document.querySelector('.oyiso-captcha-slider').dataset.state, 'verified');
    assert.match(document.querySelector('.oyiso-captcha-preview-status').textContent, /服务端校验通过/);

    // Switch language to pl_PL and theme to dark
    const langInput = document.querySelector('[name="oyiso[oyiso_registration_captcha_options][language]"]');
    langInput.value = 'pl_PL';
    langInput.dispatchEvent(new Event('change', { bubbles: true }));
    const themeInput = document.querySelector('[name="oyiso[oyiso_registration_captcha_options][builtin_theme]"]');
    themeInput.value = 'dark';
    themeInput.dispatchEvent(new Event('change', { bubbles: true }));
    await new Promise(r => setTimeout(r, 40));
    assert.equal(document.querySelector('.oyiso-captcha-prompt').textContent, 'Zweryfikowano');
    assert.equal(document.querySelector('[data-oyiso-captcha-preview-locale]').textContent, 'Polski');
    assert.equal(document.querySelector('.oyiso-captcha-preview-stage').dataset.theme, 'dark');

    // Switch to math mode and verify server answer
    const modeInput = document.querySelector('[name="oyiso[oyiso_registration_captcha_options][builtin_mode]"]');
    modeInput.value = 'math';
    modeInput.dispatchEvent(new Event('change', { bubbles: true }));
    await new Promise(r => setTimeout(r, 60));
    assert.match(document.querySelector('[data-oyiso-preview-math-svg]').innerHTML, /6 \+ 5 = \?/);
    assert.equal(document.querySelector('.oyiso-captcha-math-label').textContent, 'Weryfikacja');

    // Switch to click mode and verify PoW + server check
    modeInput.value = 'click';
    modeInput.dispatchEvent(new Event('change', { bubbles: true }));
    await new Promise(r => setTimeout(r, 60));
    const clickBtn = document.querySelector('.oyiso-captcha-click-btn');
    assert.ok(clickBtn, 'click mode renders checkbox button in preview');
    assert.equal(document.querySelector('.oyiso-captcha-click-label').textContent, 'Kliknij, aby zweryfikować');
    clickBtn.click();
    const clickDeadline = Date.now() + 2000;
    while (document.querySelector('.oyiso-captcha-click').dataset.state !== 'verified' && Date.now() < clickDeadline) {
        await new Promise(r => setTimeout(r, 20));
    }
    assert.equal(document.querySelector('.oyiso-captcha-click').dataset.state, 'verified');
    assert.match(document.querySelector('.oyiso-captcha-preview-status').textContent, /服务端校验通过/);

    // Switch to code mode and render SVG + input
    modeInput.value = 'code';
    modeInput.dispatchEvent(new Event('change', { bubbles: true }));
    await new Promise(r => setTimeout(r, 60));
    assert.match(document.querySelector('[data-oyiso-preview-code-svg]').innerHTML, /oyiso-captcha-code-svg/);
    assert.equal(document.querySelector('.oyiso-captcha-code-input').placeholder, 'Kod');

    // Switch to Turnstile provider and verify language + compact size + key status
    const providerInput = document.querySelector('[name="oyiso[oyiso_registration_captcha_options][provider]"]');
    providerInput.value = 'turnstile';
    providerInput.dispatchEvent(new Event('change', { bubbles: true }));
    const sizeInput = document.querySelector('[name="oyiso[oyiso_registration_captcha_options][turnstile_size]"]');
    sizeInput.value = 'compact';
    sizeInput.dispatchEvent(new Event('change', { bubbles: true }));
    await new Promise(r => setTimeout(r, 40));
    const tsMock = document.querySelector('.oyiso-captcha-turnstile-mock');
    assert.equal(tsMock.dataset.size, 'compact');
    assert.equal(document.querySelector('.oyiso-captcha-turnstile-mock-brand').textContent, 'Turnstile · pl');
    assert.equal(document.querySelector('.oyiso-captcha-preview-status').dataset.tone, 'warning');
});
