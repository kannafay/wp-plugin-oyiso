const { test } = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { JSDOM } = require('jsdom');

const repo = path.resolve(__dirname, '../..');
const runtimeJs = fs.readFileSync(path.join(repo, 'src/wp-optimize/security/assets/registration-captcha.js'), 'utf8');
const runtimeCss = fs.readFileSync(path.join(repo, 'src/wp-optimize/security/assets/registration-captcha.css'), 'utf8');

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

test('built-in slider blocks unverified submit, completes via pointer drag or keyboard, and populates valid PoW', t => {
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

    // Keyboard ArrowRight 4x completes smoothly
    for (let i = 0; i < 4; i++) {
        handle.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true, cancelable: true }));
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

test('Turnstile renders multiple independent slots and checkout #createaccount toggles widget visibility', t => {
    const rendered = [];
    const resetIds = [];
    let seq = 1;
    const mockTurnstile = {
        render(el, opts) {
            const id = 'widget-' + seq++;
            rendered.push({ action: opts.action, sitekey: opts.sitekey, theme: opts.theme, size: opts.size });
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
                <div class="oyiso-turnstile-slot" data-sitekey="0x4AAA_demo" data-theme="dark" data-size="flexible" data-action="wc_checkout_register"></div>
            </div>
        </div>
        <div class="oyiso-captcha-field" data-oyiso-captcha-scope="wp_login" data-oyiso-captcha-provider="turnstile">
            <div class="oyiso-turnstile-slot" data-sitekey="0x4AAA_demo" data-theme="auto" data-size="normal" data-action="wp_login"></div>
        </div>
    `;
    const dom = bootCaptchaDom(t, html, { turnstile: mockTurnstile });
    assert.equal(rendered.length, 2, 'renders both checkout and login Turnstile slots independently');
    assert.deepEqual(rendered.map(r => r.action), ['wc_checkout_register', 'wp_login']);

    const wrap = dom.window.document.querySelector('.oyiso-captcha-checkout-wrap');
    const checkbox = dom.window.document.getElementById('createaccount');
    assert.equal(wrap.hidden, true, 'hidden initially while #createaccount is unchecked');

    checkbox.checked = true;
    checkbox.dispatchEvent(new dom.window.Event('change', { bubbles: true }));
    assert.equal(wrap.hidden, false, 'revealed when #createaccount is checked');

    dom.window.oyisoRegCaptchaRuntime.resetAllWidgets('wc_checkout_register');
    assert.deepEqual(resetIds, ['widget-1'], 'resets only the targeted checkout widget');

    // CSS uses unified blue focus rings and offscreen honeypot positioning
    assert.match(runtimeCss, /--oyiso-rc-ring:\s*rgba\(56,\s*88,\s*233,\s*0\.22\)/);
    assert.match(runtimeCss, /\.oyiso-captcha-hp\s*\{[\s\S]*left:\s*-9999px/);
});
