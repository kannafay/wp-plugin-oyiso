(function () {
    'use strict';

    var cfg = window.oyisoRegCaptcha || {};
    var i18n = cfg.i18n || {};

    var K = [
        0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5,
        0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174,
        0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
        0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967,
        0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85,
        0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
        0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3,
        0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2
    ];

    /** Compact RFC 6234 SHA-256 (works identically on HTTP & HTTPS without WebCrypto). */
    function sha256Hex(ascii) {
        var bytes = [];
        for (var i = 0; i < ascii.length; i++) {
            var code = ascii.charCodeAt(i);
            if (code < 0x80) {
                bytes.push(code);
            } else if (code < 0x800) {
                bytes.push(0xc0 | (code >> 6), 0x80 | (code & 0x3f));
            } else {
                bytes.push(0xe0 | (code >> 12), 0x80 | ((code >> 6) & 0x3f), 0x80 | (code & 0x3f));
            }
        }
        var bitLen = bytes.length * 8;
        bytes.push(0x80);
        while ((bytes.length % 64) !== 56) {
            bytes.push(0);
        }
        var hi = Math.floor(bitLen / 0x100000000);
        var lo = bitLen >>> 0;
        bytes.push((hi >>> 24) & 255, (hi >>> 16) & 255, (hi >>> 8) & 255, hi & 255);
        bytes.push((lo >>> 24) & 255, (lo >>> 16) & 255, (lo >>> 8) & 255, lo & 255);

        var h0 = 0x6a09e667, h1 = 0xbb67ae85, h2 = 0x3c6ef372, h3 = 0xa54ff53a;
        var h4 = 0x510e527f, h5 = 0x9b05688c, h6 = 0x1f83d9ab, h7 = 0x5be0cd19;
        var w = new Array(64);

        for (var offset = 0; offset < bytes.length; offset += 64) {
            for (var j = 0; j < 16; j++) {
                var idx = offset + j * 4;
                w[j] = ((bytes[idx] << 24) | (bytes[idx + 1] << 16) | (bytes[idx + 2] << 8) | bytes[idx + 3]) >>> 0;
            }
            for (var j2 = 16; j2 < 64; j2++) {
                var s0 = ((w[j2 - 15] >>> 7) | (w[j2 - 15] << 25)) ^ ((w[j2 - 15] >>> 18) | (w[j2 - 15] << 14)) ^ (w[j2 - 15] >>> 3);
                var s1 = ((w[j2 - 2] >>> 17) | (w[j2 - 2] << 15)) ^ ((w[j2 - 2] >>> 19) | (w[j2 - 2] << 13)) ^ (w[j2 - 2] >>> 10);
                w[j2] = (w[j2 - 16] + s0 + w[j2 - 7] + s1) >>> 0;
            }
            var a = h0, b = h1, c = h2, d = h3, e = h4, f = h5, g = h6, h = h7;
            for (var r = 0; r < 64; r++) {
                var S1 = ((e >>> 6) | (e << 26)) ^ ((e >>> 11) | (e << 21)) ^ ((e >>> 25) | (e << 7));
                var ch = (e & f) ^ ((~e) & g);
                var temp1 = (h + S1 + ch + K[r] + w[r]) >>> 0;
                var S0 = ((a >>> 2) | (a << 30)) ^ ((a >>> 13) | (a << 19)) ^ ((a >>> 22) | (a << 10));
                var maj = (a & b) ^ (a & c) ^ (b & c);
                var temp2 = (S0 + maj) >>> 0;
                h = g; g = f; f = e; e = (d + temp1) >>> 0;
                d = c; c = b; b = a; a = (temp1 + temp2) >>> 0;
            }
            h0 = (h0 + a) >>> 0; h1 = (h1 + b) >>> 0; h2 = (h2 + c) >>> 0; h3 = (h3 + d) >>> 0;
            h4 = (h4 + e) >>> 0; h5 = (h5 + f) >>> 0; h6 = (h6 + g) >>> 0; h7 = (h7 + h) >>> 0;
        }
        var words = [h0, h1, h2, h3, h4, h5, h6, h7];
        var out = '';
        for (var k = 0; k < words.length; k++) {
            out += ('00000000' + words[k].toString(16)).slice(-8);
        }
        return out;
    }

    function solvePow(salt, prefix) {
        var target = prefix || '000';
        for (var nonce = 0; nonce < 250000; nonce++) {
            var token = nonce.toString(36);
            if (sha256Hex(salt + ':' + token).indexOf(target) === 0) {
                return token;
            }
        }
        return '';
    }

    function solvePowAsync(salt, prefix, onDone) {
        var target = prefix || '000';
        var nonce = 0;
        var limit = 250000;
        var chunk = 450;
        var cancelled = false;

        function step() {
            if (cancelled) return;
            var end = Math.min(limit, nonce + chunk);
            for (; nonce < end; nonce++) {
                var token = nonce.toString(36);
                if (sha256Hex(salt + ':' + token).indexOf(target) === 0) {
                    onDone(token);
                    return;
                }
            }
            if (nonce < limit) {
                window.setTimeout(step, 0);
            } else {
                onDone('');
            }
        }

        if (typeof window.requestAnimationFrame === 'function') {
            window.requestAnimationFrame(function () {
                window.setTimeout(step, 0);
            });
        } else {
            window.setTimeout(step, 0);
        }

        return function cancel() {
            cancelled = true;
        };
    }

    function isElementVisible(el) {
        if (!el) return false;
        if (el.hidden || el.closest('[hidden]')) return false;
        if (window.getComputedStyle) {
            var style = window.getComputedStyle(el);
            if (style.display === 'none' || style.visibility === 'hidden') return false;
        }
        return true;
    }

    function initSlider(box) {
        if (box.dataset.oyisoBound === '1') return;
        box.dataset.oyisoBound = '1';

        var field = box.closest('.oyiso-captcha-field');
        var track = box.querySelector('[data-oyiso-captcha-track]');
        var fill = box.querySelector('[data-oyiso-captcha-fill]');
        var promptEl = box.querySelector('[data-oyiso-captcha-prompt]');
        var handle = box.querySelector('[data-oyiso-captcha-handle]');
        var powInput = box.querySelector('[data-oyiso-captcha-pow]');
        var durInput = box.querySelector('[data-oyiso-captcha-duration]');
        var movesInput = box.querySelector('[data-oyiso-captcha-moves]');
        if (!track || !fill || !handle || !powInput) return;

        var dragging = false;
        var verifying = false;
        var verified = false;
        var startClientX = 0;
        var dragOriginX = 0;
        var startTime = 0;
        var moves = 0;
        var currentX = 0;
        var pendingX = 0;
        var rafId = 0;
        var keyProgress = 0;
        var cancelPow = null;
        var geom = { innerW: 254, handleW: 44, max: 210 };

        function measure() {
            var trackW = track.clientWidth || 260;
            var handleW = handle.offsetWidth || 44;
            var innerW = Math.max(handleW + 40, trackW - 6);
            geom.innerW = innerW;
            geom.handleW = handleW;
            geom.max = Math.max(40, innerW - handleW);
            return geom;
        }

        function applyVisual(px, animate) {
            var max = geom.max;
            var clamped = Math.max(0, Math.min(max, px));
            currentX = clamped;
            var ratio = max > 0 ? clamped / max : 0;
            var fillRatio = clamped <= 0
                ? 0
                : clamped >= max
                    ? 1
                    : Math.min(1, (clamped + geom.handleW * 0.5) / geom.innerW);
            var rightClip = ((1 - fillRatio) * 100).toFixed(3);
            var ease = '280ms cubic-bezier(0.22, 1, 0.36, 1)';
            handle.style.transition = animate ? 'transform ' + ease + ', background-color 160ms ease, color 160ms ease, box-shadow 150ms ease' : 'background-color 120ms ease, color 120ms ease, box-shadow 120ms ease';
            fill.style.transition = animate ? 'clip-path ' + ease + ', background-color 180ms ease' : 'none';
            handle.style.transform = 'translate3d(' + clamped.toFixed(2) + 'px, 0, 0)';
            fill.style.clipPath = 'inset(0 ' + rightClip + '% 0 0 round 6px)';
            if (promptEl && dragging) {
                promptEl.style.opacity = String(Math.max(0, 1 - ratio * 1.65).toFixed(3));
            } else if (promptEl) {
                promptEl.style.opacity = '';
            }
            handle.setAttribute('aria-valuenow', String(Math.round(ratio * 100)));
        }

        function setPosition(px, animate) {
            measure();
            applyVisual(px, animate);
        }

        function cancelScheduledFrame() {
            if (rafId && typeof window.cancelAnimationFrame === 'function') {
                window.cancelAnimationFrame(rafId);
            }
            rafId = 0;
        }

        function completeVerification(elapsedMs, moveCount) {
            if (verified || verifying) return;
            verifying = true;
            dragging = false;
            cancelScheduledFrame();
            measure();
            applyVisual(geom.max, true);
            box.dataset.state = 'verifying';
            if (promptEl) {
                promptEl.style.opacity = '';
                promptEl.textContent = i18n.verifying || 'Verifying…';
            }

            var salt = box.dataset.salt || '';
            var prefix = box.dataset.prefix || '000';
            if (cancelPow) cancelPow();
            cancelPow = solvePowAsync(salt, prefix, function (pow) {
                cancelPow = null;
                verifying = false;
                if (!pow) {
                    box.dataset.state = 'error';
                    if (promptEl) promptEl.textContent = i18n.failed || 'Verification failed, try again';
                    setPosition(0, true);
                    return;
                }

                verified = true;
                powInput.value = pow;
                if (durInput) durInput.value = String(Math.max(150, Math.round(elapsedMs)));
                if (movesInput) movesInput.value = String(Math.max(3, moveCount));
                measure();
                applyVisual(geom.max, true);
                box.dataset.state = 'verified';
                if (promptEl) {
                    promptEl.style.opacity = '';
                    promptEl.textContent = i18n.verified || 'Verified';
                }
                handle.setAttribute('aria-valuenow', '100');
                handle.disabled = true;
            });
        }

        function resetSlider() {
            if (cancelPow) {
                cancelPow();
                cancelPow = null;
            }
            cancelScheduledFrame();
            verified = false;
            verifying = false;
            dragging = false;
            keyProgress = 0;
            moves = 0;
            powInput.value = '';
            if (durInput) durInput.value = '';
            if (movesInput) movesInput.value = '';
            handle.disabled = false;
            box.dataset.state = 'idle';
            if (promptEl) {
                promptEl.style.opacity = '';
                promptEl.textContent = i18n.slidePrompt || 'Slide right to verify';
            }
            setPosition(0, true);
        }

        function onPointerDown(event) {
            if (verified || verifying || box.dataset.refreshing === '1') return;
            if (event.button !== undefined && event.button !== 0) return;
            measure();
            cancelScheduledFrame();
            dragging = true;
            dragOriginX = currentX;
            startClientX = event.clientX;
            startTime = Date.now();
            moves = 1;
            box.dataset.state = 'dragging';
            if (promptEl) promptEl.textContent = i18n.slidePrompt || 'Slide right to verify';
            if (typeof handle.setPointerCapture === 'function' && event.pointerId !== undefined) {
                try { handle.setPointerCapture(event.pointerId); } catch (_) { /* ignore */ }
            }
            event.preventDefault();
        }

        function onPointerMove(event) {
            if (!dragging || verified || verifying) return;
            moves++;
            var nextX = dragOriginX + (event.clientX - startClientX);
            pendingX = nextX;
            if (nextX >= geom.max - 2) {
                completeVerification(Date.now() - startTime, moves);
                return;
            }
            if (!rafId) {
                if (typeof window.requestAnimationFrame === 'function') {
                    rafId = window.requestAnimationFrame(function () {
                        rafId = 0;
                        if (dragging && !verified && !verifying) {
                            applyVisual(pendingX, false);
                        }
                    });
                } else {
                    applyVisual(pendingX, false);
                }
            }
        }

        function onPointerUp() {
            if (!dragging || verified || verifying) return;
            dragging = false;
            cancelScheduledFrame();
            if (currentX >= geom.max * 0.90) {
                completeVerification(Date.now() - startTime, moves);
            } else {
                box.dataset.state = 'idle';
                applyVisual(0, true);
            }
        }

        handle.addEventListener('pointerdown', onPointerDown);
        window.addEventListener('pointermove', onPointerMove);
        window.addEventListener('pointerup', onPointerUp);
        window.addEventListener('pointercancel', onPointerUp);
        window.addEventListener('resize', function () {
            if (verified || verifying) {
                measure();
                applyVisual(geom.max, false);
            }
        });

        handle.addEventListener('keydown', function (event) {
            if (verified || verifying || box.dataset.refreshing === '1') return;
            measure();
            if (event.key === 'ArrowRight') {
                event.preventDefault();
                if (!startTime) startTime = Date.now();
                moves += 2;
                keyProgress = Math.min(1, keyProgress + 0.25);
                applyVisual(geom.max * keyProgress, true);
                if (keyProgress >= 0.99) {
                    completeVerification(Math.max(220, Date.now() - startTime), Math.max(4, moves));
                }
            } else if (event.key === 'ArrowLeft') {
                event.preventDefault();
                keyProgress = Math.max(0, keyProgress - 0.25);
                applyVisual(geom.max * keyProgress, true);
            } else if (event.key === 'Enter' || event.key === ' ' || event.key === 'End') {
                event.preventDefault();
                completeVerification(260, 5);
            }
        });

        var form = field ? field.closest('form') : null;
        if (form) {
            form.addEventListener('submit', function (event) {
                if (verified || !isElementVisible(field)) return;
                event.preventDefault();
                box.dataset.state = 'error';
                if (promptEl) promptEl.textContent = i18n.completeFirst || 'Please complete the human verification.';
                handle.focus();
            });
        }

        box._oyisoReset = function () {
            resetSlider();
            refreshChallenge(field, box, resetSlider);
        };
    }

    function refreshChallenge(field, box, onApplied) {
        if (!field || !cfg.ajaxUrl || !cfg.refreshAction) return;
        var scope = field.dataset.oyisoCaptchaScope || 'wp_register';
        var btn = box.querySelector('[data-oyiso-captcha-refresh]');
        var clickBtn = box.querySelector('[data-oyiso-captcha-click]');
        var handleEl = box.querySelector('[data-oyiso-captcha-handle]');
        var idInput = box.querySelector('[data-oyiso-captcha-id]');
        if (btn) {
            btn.disabled = true;
            btn.dataset.loading = 'true';
        }
        if (clickBtn) clickBtn.disabled = true;
        if (handleEl) handleEl.setAttribute('aria-disabled', 'true');
        if (idInput) idInput.value = '';
        box.dataset.refreshing = '1';

        var body = new URLSearchParams();
        body.set('action', cfg.refreshAction);
        body.set('scope', scope);

        fetch(cfg.ajaxUrl, {
            method: 'POST',
            credentials: 'same-origin',
            body: body
        })
            .then(function (res) { return res.json(); })
            .then(function (payload) {
                if (!payload || !payload.success || !payload.data) return;
                var data = payload.data;
                if (idInput && data.id) idInput.value = data.id;
                var tsInput = field.querySelector('[data-oyiso-hp-ts]');
                var sigInput = field.querySelector('[data-oyiso-hp-sig]');
                if (tsInput && data.ts) tsInput.value = String(data.ts);
                if (sigInput && data.sig) sigInput.value = String(data.sig);

                if (data.mode === 'math' || data.mode === 'code') {
                    var svgWrap = box.querySelector('[data-oyiso-captcha-svg]');
                    if (svgWrap && data.svg) svgWrap.innerHTML = data.svg;
                    var ansInput = box.querySelector('.oyiso-captcha-math-input');
                    if (ansInput) {
                        ansInput.value = '';
                        ansInput.focus();
                    }
                } else if (data.mode === 'slider' || data.mode === 'click') {
                    if (data.salt) box.dataset.salt = data.salt;
                    if (data.prefix) box.dataset.prefix = data.prefix;
                }
            })
            .catch(function () { /* keep current challenge on transient failure */ })
            .finally(function () {
                delete box.dataset.refreshing;
                if (btn) {
                    btn.disabled = false;
                    delete btn.dataset.loading;
                }
                if (clickBtn) clickBtn.disabled = false;
                if (handleEl) handleEl.removeAttribute('aria-disabled');
                if (typeof onApplied === 'function') {
                    onApplied();
                }
            });
    }

    function initClick(box) {
        if (box.dataset.oyisoBound === '1') return;
        box.dataset.oyisoBound = '1';

        var field = box.closest('.oyiso-captcha-field');
        var btn = box.querySelector('[data-oyiso-captcha-click]');
        var promptEl = box.querySelector('[data-oyiso-captcha-prompt]');
        var powInput = box.querySelector('[data-oyiso-captcha-pow]');
        var durInput = box.querySelector('[data-oyiso-captcha-duration]');
        if (!btn || !powInput) return;

        var mountTime = Date.now();
        var verifying = false;
        var verified = false;
        var cancelPow = null;

        function resetClick() {
            if (cancelPow) {
                cancelPow();
                cancelPow = null;
            }
            verifying = false;
            verified = false;
            mountTime = Date.now();
            powInput.value = '';
            if (durInput) durInput.value = '';
            box.dataset.state = 'idle';
            btn.disabled = false;
            btn.setAttribute('aria-checked', 'false');
            btn.removeAttribute('aria-busy');
            if (promptEl) promptEl.textContent = i18n.clickPrompt || 'Click to verify';
        }

        function startVerify() {
            if (verified || verifying) return;
            verifying = true;
            box.dataset.state = 'verifying';
            btn.setAttribute('aria-busy', 'true');
            if (promptEl) promptEl.textContent = i18n.verifying || 'Verifying…';

            var salt = box.dataset.salt || '';
            var prefix = box.dataset.prefix || '000';
            if (cancelPow) cancelPow();
            cancelPow = solvePowAsync(salt, prefix, function (pow) {
                cancelPow = null;
                verifying = false;
                btn.removeAttribute('aria-busy');
                if (!pow) {
                    box.dataset.state = 'error';
                    btn.setAttribute('aria-checked', 'false');
                    if (promptEl) promptEl.textContent = i18n.failed || 'Verification failed, try again';
                    return;
                }
                verified = true;
                powInput.value = pow;
                if (durInput) durInput.value = String(Math.max(150, Date.now() - mountTime));
                box.dataset.state = 'verified';
                btn.setAttribute('aria-checked', 'true');
                btn.disabled = true;
                if (promptEl) promptEl.textContent = i18n.verified || 'Verified';
            });
        }

        btn.addEventListener('click', function () {
            startVerify();
        });

        var form = field ? field.closest('form') : null;
        if (form) {
            form.addEventListener('submit', function (event) {
                if (verified || !isElementVisible(field)) return;
                event.preventDefault();
                box.dataset.state = 'error';
                if (promptEl) promptEl.textContent = i18n.completeFirst || 'Please complete the human verification.';
                btn.focus();
            });
        }

        box._oyisoReset = function () {
            resetClick();
            refreshChallenge(field, box, resetClick);
        };
    }

    function initMath(box) {
        if (box.dataset.oyisoBound === '1') return;
        box.dataset.oyisoBound = '1';
        var field = box.closest('.oyiso-captcha-field');
        var refreshBtn = box.querySelector('[data-oyiso-captcha-refresh]');
        if (refreshBtn) {
            refreshBtn.addEventListener('click', function () {
                refreshChallenge(field, box);
            });
        }
        var refreshVisual = box.querySelector('[data-oyiso-captcha-refresh-visual]');
        if (refreshVisual) {
            refreshVisual.addEventListener('click', function () {
                refreshChallenge(field, box);
            });
        }
        box._oyisoReset = function () {
            refreshChallenge(field, box);
        };
    }

    function renderTurnstileSlots() {
        if (!window.turnstile || typeof window.turnstile.render !== 'function') return;
        var slots = document.querySelectorAll('.oyiso-turnstile-slot');
        for (var i = 0; i < slots.length; i++) {
            var slot = slots[i];
            if (slot.dataset.oyisoRendered === '1') continue;
            var sitekey = slot.dataset.sitekey || '';
            if (!sitekey) continue;
            slot.dataset.oyisoRendered = '1';
            try {
                var widgetId = window.turnstile.render(slot, {
                    sitekey: sitekey,
                    theme: slot.dataset.theme || 'auto',
                    size: slot.dataset.size || 'normal',
                    language: slot.dataset.language || 'auto',
                    action: slot.dataset.action || 'register'
                });
                slot.dataset.oyisoWidgetId = String(widgetId);
            } catch (_) {
                delete slot.dataset.oyisoRendered;
            }
        }
    }

    function resetAllWidgets(scope) {
        var selector = scope ? '.oyiso-captcha-field[data-oyiso-captcha-scope="' + scope + '"]' : '.oyiso-captcha-field';
        var fields = document.querySelectorAll(selector);
        for (var i = 0; i < fields.length; i++) {
            var field = fields[i];
            var box = field.querySelector('.oyiso-captcha-box');
            if (box && typeof box._oyisoReset === 'function') {
                box._oyisoReset();
            }
            var slot = field.querySelector('.oyiso-turnstile-slot');
            if (slot && slot.dataset.oyisoWidgetId && window.turnstile && typeof window.turnstile.reset === 'function') {
                try { window.turnstile.reset(slot.dataset.oyisoWidgetId); } catch (_) { /* ignore */ }
            }
        }
    }

    function syncCheckoutVisibility() {
        var wrap = document.querySelector('.oyiso-captcha-checkout-wrap');
        if (!wrap) return;
        var checkbox = document.getElementById('createaccount');
        if (!checkbox) {
            // Registration is required (no optional checkbox) -> always visible.
            wrap.hidden = false;
            return;
        }
        var shouldShow = !!checkbox.checked;
        wrap.hidden = !shouldShow;
        var mathInput = wrap.querySelector('.oyiso-captcha-math-input');
        if (mathInput) {
            mathInput.required = shouldShow;
        }
    }

    function initAll() {
        var clicks = document.querySelectorAll('.oyiso-captcha-click');
        for (var c = 0; c < clicks.length; c++) {
            initClick(clicks[c]);
        }
        var sliders = document.querySelectorAll('.oyiso-captcha-slider');
        for (var i = 0; i < sliders.length; i++) {
            initSlider(sliders[i]);
        }
        var maths = document.querySelectorAll('.oyiso-captcha-math');
        for (var j = 0; j < maths.length; j++) {
            initMath(maths[j]);
        }
        renderTurnstileSlots();
        syncCheckoutVisibility();

        var createCheckbox = document.getElementById('createaccount');
        if (createCheckbox && createCheckbox.dataset.oyisoCaptchaBound !== '1') {
            createCheckbox.dataset.oyisoCaptchaBound = '1';
            createCheckbox.addEventListener('change', syncCheckoutVisibility);
        }
    }

    window.oyisoTurnstileReady = function () {
        renderTurnstileSlots();
    };

    window.oyisoRegCaptchaRuntime = {
        sha256Hex: sha256Hex,
        solvePow: solvePow,
        initAll: initAll,
        resetAllWidgets: resetAllWidgets
    };

    if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', initAll);
    } else {
        initAll();
    }

    if (window.jQuery) {
        window.jQuery(document.body)
            .on('checkout_error', function () {
                resetAllWidgets('wc_checkout_register');
            })
            .on('updated_checkout', function () {
                initAll();
            });
    }
})();
