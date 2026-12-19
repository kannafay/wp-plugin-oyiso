import { useCallback, useEffect, useMemo, useRef, useState } from '@wordpress/element';
import { Check, ChevronRight, RefreshCw, RotateCcw, ShieldCheck } from 'lucide-react';
import { SettingsButton, SettingsTooltip, SmoothHeightStage } from './form-controls';
import { normalizeMaintenanceColor, previewEventName } from './checkout-maintenance-widgets';

const DEFAULT_ACCENT = '#3858e9';

const SHA_K = [
    0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5,
    0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174,
    0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
    0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967,
    0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85,
    0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
    0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3,
    0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2,
];

function sha256Hex(ascii) {
    const bytes = [];
    for (let i = 0; i < ascii.length; i++) {
        const code = ascii.charCodeAt(i);
        if (code < 0x80) bytes.push(code);
        else if (code < 0x800) bytes.push(0xc0 | (code >> 6), 0x80 | (code & 0x3f));
        else bytes.push(0xe0 | (code >> 12), 0x80 | ((code >> 6) & 0x3f), 0x80 | (code & 0x3f));
    }
    const bitLen = bytes.length * 8;
    bytes.push(0x80);
    while (bytes.length % 64 !== 56) bytes.push(0);
    const hi = Math.floor(bitLen / 0x100000000);
    const lo = bitLen >>> 0;
    bytes.push((hi >>> 24) & 255, (hi >>> 16) & 255, (hi >>> 8) & 255, hi & 255);
    bytes.push((lo >>> 24) & 255, (lo >>> 16) & 255, (lo >>> 8) & 255, lo & 255);

    let h0 = 0x6a09e667;
    let h1 = 0xbb67ae85;
    let h2 = 0x3c6ef372;
    let h3 = 0xa54ff53a;
    let h4 = 0x510e527f;
    let h5 = 0x9b05688c;
    let h6 = 0x1f83d9ab;
    let h7 = 0x5be0cd19;
    const w = new Array(64);

    for (let offset = 0; offset < bytes.length; offset += 64) {
        for (let j = 0; j < 16; j++) {
            const idx = offset + j * 4;
            w[j] = ((bytes[idx] << 24) | (bytes[idx + 1] << 16) | (bytes[idx + 2] << 8) | bytes[idx + 3]) >>> 0;
        }
        for (let j = 16; j < 64; j++) {
            const s0 = ((w[j - 15] >>> 7) | (w[j - 15] << 25)) ^ ((w[j - 15] >>> 18) | (w[j - 15] << 14)) ^ (w[j - 15] >>> 3);
            const s1 = ((w[j - 2] >>> 17) | (w[j - 2] << 15)) ^ ((w[j - 2] >>> 19) | (w[j - 2] << 13)) ^ (w[j - 2] >>> 10);
            w[j] = (w[j - 16] + s0 + w[j - 7] + s1) >>> 0;
        }
        let a = h0;
        let b = h1;
        let c = h2;
        let d = h3;
        let e = h4;
        let f = h5;
        let g = h6;
        let h = h7;
        for (let r = 0; r < 64; r++) {
            const S1 = ((e >>> 6) | (e << 26)) ^ ((e >>> 11) | (e << 21)) ^ ((e >>> 25) | (e << 7));
            const ch = (e & f) ^ ((~e) & g);
            const temp1 = (h + S1 + ch + SHA_K[r] + w[r]) >>> 0;
            const S0 = ((a >>> 2) | (a << 30)) ^ ((a >>> 13) | (a << 19)) ^ ((a >>> 22) | (a << 10));
            const maj = (a & b) ^ (a & c) ^ (b & c);
            const temp2 = (S0 + maj) >>> 0;
            h = g;
            g = f;
            f = e;
            e = (d + temp1) >>> 0;
            d = c;
            c = b;
            b = a;
            a = (temp1 + temp2) >>> 0;
        }
        h0 = (h0 + a) >>> 0;
        h1 = (h1 + b) >>> 0;
        h2 = (h2 + c) >>> 0;
        h3 = (h3 + d) >>> 0;
        h4 = (h4 + e) >>> 0;
        h5 = (h5 + f) >>> 0;
        h6 = (h6 + g) >>> 0;
        h7 = (h7 + h) >>> 0;
    }
    return [h0, h1, h2, h3, h4, h5, h6, h7].map(word => ('00000000' + word.toString(16)).slice(-8)).join('');
}

function solvePowAsync(salt, prefix = '000') {
    return new Promise(resolve => {
        let nonce = 0;
        const limit = 250000;
        const chunk = 450;

        const step = () => {
            const end = Math.min(limit, nonce + chunk);
            for (; nonce < end; nonce++) {
                const token = nonce.toString(36);
                if (sha256Hex(`${salt}:${token}`).startsWith(prefix)) {
                    resolve(token);
                    return;
                }
            }
            if (nonce < limit) {
                window.setTimeout(step, 0);
            } else {
                resolve('');
            }
        };

        if (typeof window.requestAnimationFrame === 'function') {
            window.requestAnimationFrame(() => window.setTimeout(step, 0));
        } else {
            window.setTimeout(step, 0);
        }
    });
}

function computeCaptchaAccentVars(rawColor) {
    const hex = normalizeMaintenanceColor(rawColor, DEFAULT_ACCENT);
    const r = parseInt(hex.slice(1, 3), 16);
    const g = parseInt(hex.slice(3, 5), 16);
    const b = parseInt(hex.slice(5, 7), 16);
    const lum = (0.2126 * r + 0.7152 * g + 0.0722 * b) / 255;
    return {
        '--oyiso-rc-primary': hex,
        '--oyiso-rc-primary-fg': lum > 0.62 ? '#141926' : '#ffffff',
        '--oyiso-rc-primary-soft': `rgba(${r}, ${g}, ${b}, 0.14)`,
        '--oyiso-rc-primary-soft-dark': `rgba(${r}, ${g}, ${b}, 0.22)`,
        '--oyiso-rc-primary-border': `rgba(${r}, ${g}, ${b}, 0.46)`,
        '--oyiso-rc-ring': `rgba(${r}, ${g}, ${b}, 0.24)`,
    };
}

function resolveBrowserLocale(bundles, siteLocale) {
    const nav = typeof navigator !== 'undefined' ? String(navigator.language || '').toLowerCase() : '';
    const map = { zh: 'zh_CN', de: 'de_DE', fr: 'fr_FR', es: 'es_ES', it: 'it_IT', nl: 'nl_NL', pl: 'pl_PL', cs: 'cs_CZ', sk: 'sk_SK', hu: 'hu_HU', ro: 'ro_RO', en: 'en_AU' };
    const primary = nav.replace('_', '-').split('-')[0];
    if (map[primary] && bundles[map[primary]]) return map[primary];
    return siteLocale;
}

function turnstileLangCode(language, siteLocale) {
    if (language === 'auto') return 'auto';
    const locale = language === 'site' ? siteLocale : language;
    const norm = String(locale || 'en').toLowerCase().replace('_', '-');
    if (norm.startsWith('zh-tw') || norm.startsWith('zh-hk')) return 'zh-tw';
    if (norm.startsWith('zh')) return 'zh-cn';
    return norm.split('-')[0] || 'auto';
}

const DEFAULT_BUNDLE = {
    humanVerification: 'Human Verification',
    clickPrompt: 'Click to verify',
    slidePrompt: 'Slide right to verify',
    verifying: 'Verifying…',
    verified: 'Verified',
    failed: 'Verification failed, try again',
    completeFirst: 'Please complete the human verification.',
    codePlaceholder: 'Code',
    enterCode: 'Enter the code',
    answer: 'Answer',
    enterResult: 'Enter the result',
    refresh: 'Refresh verification',
};

export function RegistrationCaptchaPreviewWidget({ data, revertEpoch = 0 }) {
    const ajaxUrl = data?.ajaxUrl || '';
    const nonce = data?.nonce || '';
    const challengeAction = data?.challengeAction || 'oyiso_captcha_preview_challenge';
    const verifyAction = data?.verifyAction || 'oyiso_captcha_preview_verify';
    const siteLocale = data?.siteLocale || 'en_AU';
    const localeLabels = data?.localeLabels || {};
    const accentChannel = data?.accentChannel || 'captcha';
    const bundles = data?.bundles || {};
    const initial = data?.initial || {};

    const rootRef = useRef(null);
    const trackRef = useRef(null);
    const fillRef = useRef(null);
    const promptRef = useRef(null);
    const handleRef = useRef(null);
    const dragRef = useRef({
        active: false,
        startX: 0,
        originX: 0,
        startTime: 0,
        moves: 0,
        currentX: 0,
        pendingX: 0,
        rafId: 0,
        keyProgress: 0,
        geom: { innerW: 254, handleW: 44, max: 210 },
    });
    const reqSeqRef = useRef(0);
    const sliderStateRef = useRef('idle');

    const readLive = useCallback(() => {
        const form = rootRef.current?.closest?.('form') || document.querySelector('#oyiso-settings-form, form');
        const findField = name => {
            const full = `oyiso[oyiso_registration_captcha_options][${name}]`;
            return form?.elements?.namedItem?.(full)
                || form?.querySelector?.(`[name="${full.replace(/["\\]/g, '\\$&')}"]`);
        };
        const readEnum = (name, fallback) => {
            const el = findField(name);
            return el && typeof el.value === 'string' && el.value !== '' ? el.value : fallback;
        };
        const siteKeyEl = findField('turnstile_site_key');
        const siteKeyRaw = siteKeyEl && typeof siteKeyEl.value === 'string'
            ? siteKeyEl.value
            : (initial.turnstile_site_key || '');
        const secretEl = findField('turnstile_secret_key');
        const secretVal = secretEl && typeof secretEl.value === 'string' ? secretEl.value.trim() : '';
        const hasSecret = secretEl
            ? (secretVal !== '__oyiso_secret_clear__' && (secretVal !== '' || secretEl.dataset?.hasSecret === '1'))
            : Boolean(initial.has_secret_key);
        const accentEl = findField('builtin_accent');
        const accentRawVal = accentEl?.dataset?.oyisoEffectiveAccent || accentEl?.value;
        const rawAccent = typeof accentRawVal === 'string' && accentRawVal !== ''
            ? accentRawVal
            : (initial.builtin_accent || DEFAULT_ACCENT);
        return {
            provider: readEnum('provider', initial.provider || 'builtin'),
            builtin_mode: readEnum('builtin_mode', initial.builtin_mode || 'slider'),
            builtin_theme: readEnum('builtin_theme', initial.builtin_theme || 'light'),
            builtin_accent: normalizeMaintenanceColor(rawAccent, DEFAULT_ACCENT),
            language: readEnum('language', initial.language || 'site'),
            turnstile_site_key: siteKeyRaw.trim(),
            has_secret_key: hasSecret,
            turnstile_theme: readEnum('turnstile_theme', initial.turnstile_theme || 'auto'),
            turnstile_size: readEnum('turnstile_size', initial.turnstile_size || 'normal'),
        };
    }, [initial]);

    const [live, setLive] = useState(() => ({
        provider: initial.provider || 'builtin',
        builtin_mode: initial.builtin_mode || 'slider',
        builtin_theme: initial.builtin_theme || 'light',
        builtin_accent: normalizeMaintenanceColor(initial.builtin_accent, DEFAULT_ACCENT),
        language: initial.language || 'site',
        turnstile_site_key: initial.turnstile_site_key || '',
        has_secret_key: Boolean(initial.has_secret_key),
        turnstile_theme: initial.turnstile_theme || 'auto',
        turnstile_size: initial.turnstile_size || 'normal',
    }));

    const [challenge, setChallenge] = useState(null);
    const [loadingChallenge, setLoadingChallenge] = useState(false);
    const [sliderState, setSliderState] = useState('idle'); // idle | dragging | verifying | verified | error
    const [clickState, setClickState] = useState('idle'); // idle | verifying | verified | error
    const [mathAnswer, setMathAnswer] = useState('');
    const [verifying, setVerifying] = useState(false);
    const [statusNote, setStatusNote] = useState(null); // { tone: 'success'|'error', text: string }

    const clickStateRef = useRef('idle');
    clickStateRef.current = clickState;
    const clickMountTimeRef = useRef(Date.now());
    sliderStateRef.current = sliderState;

    useEffect(() => {
        const form = rootRef.current?.closest?.('form') || document.querySelector('#oyiso-settings-form, form');
        const accentEvent = previewEventName(accentChannel, 'accent');
        const sync = () => {
            const next = readLive();
            setLive(prev => (JSON.stringify(prev) === JSON.stringify(next) ? prev : next));
        };
        const onAccentPreview = event => {
            if (typeof event.detail !== 'string') return;
            const nextAccent = normalizeMaintenanceColor(event.detail, DEFAULT_ACCENT);
            setLive(prev => (prev.builtin_accent === nextAccent ? prev : { ...prev, builtin_accent: nextAccent }));
        };
        sync();
        const frame = typeof requestAnimationFrame === 'function' ? requestAnimationFrame(sync) : 0;
        document.addEventListener(accentEvent, onAccentPreview);
        const onReset = () => {
            if (typeof requestAnimationFrame === 'function') requestAnimationFrame(sync);
            else sync();
        };
        document.addEventListener('oyiso-settings-restored', onReset);
        if (!form) {
            return () => {
                if (frame && typeof cancelAnimationFrame === 'function') cancelAnimationFrame(frame);
                document.removeEventListener(accentEvent, onAccentPreview);
                document.removeEventListener('oyiso-settings-restored', onReset);
            };
        }
        form.addEventListener('change', sync);
        form.addEventListener('input', sync);
        form.addEventListener('reset', onReset);
        return () => {
            if (frame && typeof cancelAnimationFrame === 'function') cancelAnimationFrame(frame);
            document.removeEventListener(accentEvent, onAccentPreview);
            document.removeEventListener('oyiso-settings-restored', onReset);
            form.removeEventListener('change', sync);
            form.removeEventListener('input', sync);
            form.removeEventListener('reset', onReset);
        };
    }, [readLive, revertEpoch, accentChannel]);

    const activeLocale = useMemo(() => {
        if (live.language === 'auto') return resolveBrowserLocale(bundles, siteLocale);
        if (live.language !== 'site' && bundles[live.language]) return live.language;
        return siteLocale;
    }, [live.language, bundles, siteLocale]);

    const i18n = bundles[activeLocale] || bundles[siteLocale] || DEFAULT_BUNDLE;
    const accentVars = useMemo(() => computeCaptchaAccentVars(live.builtin_accent), [live.builtin_accent]);

    const measureSlider = useCallback(() => {
        const trackW = trackRef.current?.clientWidth || 260;
        const handleW = handleRef.current?.offsetWidth || 44;
        const innerW = Math.max(handleW + 40, trackW - 6);
        const max = Math.max(40, innerW - handleW);
        dragRef.current.geom = { innerW, handleW, max };
        return dragRef.current.geom;
    }, []);

    const applySliderDom = useCallback((px, animate, isDragging = false) => {
        const d = dragRef.current;
        const { innerW, handleW, max } = d.geom;
        const clamped = Math.max(0, Math.min(max, px));
        d.currentX = clamped;
        const ratio = max > 0 ? clamped / max : 0;
        const fillRatio = clamped <= 0
            ? 0
            : clamped >= max
                ? 1
                : Math.min(1, (clamped + handleW * 0.5) / innerW);
        const rightClip = ((1 - fillRatio) * 100).toFixed(3);
        const ease = '280ms cubic-bezier(0.22, 1, 0.36, 1)';
        if (handleRef.current) {
            handleRef.current.style.transition = animate
                ? `transform ${ease}, background-color 160ms ease, color 160ms ease, box-shadow 150ms ease`
                : 'background-color 120ms ease, color 120ms ease, box-shadow 120ms ease';
            handleRef.current.style.transform = `translate3d(${clamped.toFixed(2)}px, 0, 0)`;
            handleRef.current.setAttribute('aria-valuenow', String(Math.round(ratio * 100)));
        }
        if (fillRef.current) {
            fillRef.current.style.transition = animate ? `clip-path ${ease}, background-color 180ms ease` : 'none';
            fillRef.current.style.clipPath = `inset(0 ${rightClip}% 0 0 round 6px)`;
        }
        if (promptRef.current) {
            promptRef.current.style.opacity = isDragging ? String(Math.max(0, 1 - ratio * 1.65).toFixed(3)) : '';
        }
    }, []);

    const loadChallenge = useCallback(async mode => {
        if (!ajaxUrl || !nonce) return;
        const seq = ++reqSeqRef.current;
        const d = dragRef.current;
        if (d.rafId && typeof window.cancelAnimationFrame === 'function') {
            window.cancelAnimationFrame(d.rafId);
        }
        d.active = false;
        d.rafId = 0;
        d.currentX = 0;
        d.pendingX = 0;
        d.originX = 0;
        d.keyProgress = 0;
        d.moves = 0;
        setLoadingChallenge(true);
        setSliderState('idle');
        setClickState('idle');
        clickMountTimeRef.current = Date.now();
        setMathAnswer('');
        setStatusNote(null);
        measureSlider();
        applySliderDom(0, true, false);

        const body = new URLSearchParams();
        body.set('action', challengeAction);
        body.set('nonce', nonce);
        body.set('mode', mode);
        try {
            const res = await fetch(ajaxUrl, { method: 'POST', credentials: 'same-origin', body });
            const json = await res.json().catch(() => null);
            if (seq !== reqSeqRef.current) return;
            if (res.ok && json?.success && json.data) {
                setChallenge(json.data);
            }
        } catch {
            if (seq === reqSeqRef.current) {
                setStatusNote({ tone: 'error', text: '无法获取测试挑战，请重试。' });
            }
        } finally {
            if (seq === reqSeqRef.current) setLoadingChallenge(false);
        }
    }, [ajaxUrl, nonce, challengeAction, measureSlider, applySliderDom]);

    useEffect(() => {
        if (live.provider !== 'builtin') return;
        loadChallenge(live.builtin_mode);
    }, [live.provider, live.builtin_mode, loadChallenge]);

    const verifyOnServer = useCallback(async payload => {
        if (!ajaxUrl || !nonce || !challenge?.id) return { ok: false, message: '缺少服务端挑战令牌' };
        setVerifying(true);
        const body = new URLSearchParams();
        body.set('action', verifyAction);
        body.set('nonce', nonce);
        body.set('language', live.language);
        body.set('oyiso_captcha_id', challenge.id);
        for (const [k, v] of Object.entries(payload)) {
            body.set(k, String(v));
        }
        try {
            const res = await fetch(ajaxUrl, { method: 'POST', credentials: 'same-origin', body });
            const json = await res.json().catch(() => null);
            if (res.ok && json?.success) {
                return { ok: true, message: json.data?.message || i18n.verified };
            }
            return { ok: false, message: json?.data?.message || i18n.failed };
        } catch {
            return { ok: false, message: i18n.failed };
        } finally {
            setVerifying(false);
        }
    }, [ajaxUrl, nonce, verifyAction, challenge, live.language, i18n]);

    const completeSlider = useCallback(async (elapsedMs, moveCount) => {
        if (sliderStateRef.current === 'verified' || sliderStateRef.current === 'verifying') return;
        const d = dragRef.current;
        if (d.rafId && typeof window.cancelAnimationFrame === 'function') {
            window.cancelAnimationFrame(d.rafId);
            d.rafId = 0;
        }
        d.active = false;
        const geom = measureSlider();
        if (!challenge?.salt) {
            setSliderState('error');
            applySliderDom(0, true, false);
            return;
        }

        setSliderState('verifying');
        applySliderDom(geom.max, true, false);

        const t0 = performance.now ? performance.now() : Date.now();
        const pow = await solvePowAsync(challenge.salt, challenge.prefix || '000');
        const powMs = Math.max(1, Math.round((performance.now ? performance.now() : Date.now()) - t0));
        if (!pow) {
            setSliderState('error');
            applySliderDom(0, true, false);
            setStatusNote({ tone: 'error', text: i18n.failed });
            return;
        }

        const duration = Math.max(150, Math.round(elapsedMs));
        const moves = Math.max(3, moveCount);
        const res = await verifyOnServer({
            oyiso_captcha_pow: pow,
            oyiso_captcha_duration: duration,
            oyiso_captcha_moves: moves,
        });
        if (res.ok) {
            setSliderState('verified');
            const latestGeom = measureSlider();
            applySliderDom(latestGeom.max, true, false);
            setStatusNote({
                tone: 'success',
                text: `服务端校验通过（PoW ${powMs}ms · 单次令牌已销毁）`,
            });
        } else {
            setSliderState('error');
            applySliderDom(0, true, false);
            setStatusNote({ tone: 'error', text: res.message });
            window.setTimeout(() => loadChallenge('slider'), 700);
        }
    }, [challenge, measureSlider, applySliderDom, verifyOnServer, i18n, loadChallenge]);

    useEffect(() => {
        const onMove = event => {
            const d = dragRef.current;
            if (!d.active) return;
            d.moves++;
            const nextX = d.originX + (event.clientX - d.startX);
            d.pendingX = nextX;
            if (nextX >= d.geom.max - 2) {
                d.active = false;
                completeSlider(Date.now() - d.startTime, d.moves);
                return;
            }
            if (!d.rafId) {
                if (typeof window.requestAnimationFrame === 'function') {
                    d.rafId = window.requestAnimationFrame(() => {
                        d.rafId = 0;
                        if (d.active) {
                            applySliderDom(d.pendingX, false, true);
                        }
                    });
                } else {
                    applySliderDom(d.pendingX, false, true);
                }
            }
        };
        const onUp = () => {
            const d = dragRef.current;
            if (!d.active) return;
            d.active = false;
            if (d.rafId && typeof window.cancelAnimationFrame === 'function') {
                window.cancelAnimationFrame(d.rafId);
                d.rafId = 0;
            }
            if (d.currentX >= d.geom.max * 0.90) {
                completeSlider(Date.now() - d.startTime, d.moves);
            } else {
                setSliderState('idle');
                applySliderDom(0, true, false);
            }
        };
        const onResize = () => {
            if (sliderStateRef.current === 'verified' || sliderStateRef.current === 'verifying') {
                const geom = measureSlider();
                applySliderDom(geom.max, false, false);
            }
        };
        window.addEventListener('pointermove', onMove);
        window.addEventListener('pointerup', onUp);
        window.addEventListener('pointercancel', onUp);
        window.addEventListener('resize', onResize);
        return () => {
            window.removeEventListener('pointermove', onMove);
            window.removeEventListener('pointerup', onUp);
            window.removeEventListener('pointercancel', onUp);
            window.removeEventListener('resize', onResize);
        };
    }, [completeSlider, applySliderDom, measureSlider]);

    function handlePointerDown(event) {
        if (sliderState === 'verified' || sliderState === 'verifying' || loadingChallenge) return;
        if (event.button !== undefined && event.button !== 0) return;
        const d = dragRef.current;
        if (d.rafId && typeof window.cancelAnimationFrame === 'function') {
            window.cancelAnimationFrame(d.rafId);
            d.rafId = 0;
        }
        measureSlider();
        d.active = true;
        d.originX = d.currentX;
        d.startX = event.clientX;
        d.startTime = Date.now();
        d.moves = 1;
        d.keyProgress = 0;
        setSliderState('dragging');
        setStatusNote(null);
        if (typeof handleRef.current?.setPointerCapture === 'function' && event.pointerId !== undefined) {
            try { handleRef.current.setPointerCapture(event.pointerId); } catch { /* ignore */ }
        }
        event.preventDefault();
    }

    function handleSliderKeyDown(event) {
        if (sliderState === 'verified' || sliderState === 'verifying' || loadingChallenge) return;
        const geom = measureSlider();
        const d = dragRef.current;
        if (event.key === 'ArrowRight') {
            event.preventDefault();
            if (!d.startTime) d.startTime = Date.now();
            d.moves += 2;
            d.keyProgress = Math.min(1, d.keyProgress + 0.25);
            applySliderDom(geom.max * d.keyProgress, true, false);
            if (d.keyProgress >= 0.99) {
                completeSlider(Math.max(220, Date.now() - d.startTime), Math.max(4, d.moves));
            }
        } else if (event.key === 'ArrowLeft') {
            event.preventDefault();
            d.keyProgress = Math.max(0, d.keyProgress - 0.25);
            applySliderDom(geom.max * d.keyProgress, true, false);
        } else if (event.key === 'Enter' || event.key === ' ' || event.key === 'End') {
            event.preventDefault();
            completeSlider(260, 5);
        }
    }

    async function handleClickVerify() {
        if (clickStateRef.current === 'verified' || clickStateRef.current === 'verifying' || loadingChallenge) return;
        if (!challenge?.salt || challenge.mode !== 'click') {
            setClickState('error');
            setStatusNote({ tone: 'error', text: i18n.failed });
            return;
        }
        setClickState('verifying');
        setStatusNote(null);
        const t0 = performance.now ? performance.now() : Date.now();
        const pow = await solvePowAsync(challenge.salt, challenge.prefix || '000');
        const powMs = Math.max(1, Math.round((performance.now ? performance.now() : Date.now()) - t0));
        if (!pow) {
            setClickState('error');
            setStatusNote({ tone: 'error', text: i18n.failed });
            return;
        }
        const duration = Math.max(150, Date.now() - clickMountTimeRef.current);
        const res = await verifyOnServer({
            oyiso_captcha_pow: pow,
            oyiso_captcha_duration: duration,
        });
        if (res.ok) {
            setClickState('verified');
            setStatusNote({
                tone: 'success',
                text: `服务端校验通过（PoW ${powMs}ms · 单次令牌已销毁）`,
            });
        } else {
            setClickState('error');
            setStatusNote({ tone: 'error', text: res.message });
            window.setTimeout(() => loadChallenge('click'), 700);
        }
    }

    async function handleAnswerVerify(mode) {
        if (verifying || loadingChallenge || !challenge?.id) return;
        const res = await verifyOnServer({ oyiso_captcha_answer: mathAnswer.trim() });
        if (res.ok) {
            setStatusNote({
                tone: 'success',
                text: mode === 'code'
                    ? '服务端校验通过（验证码已校验且单次令牌已销毁）'
                    : '服务端校验通过（答案已校验且单次令牌已销毁）',
            });
        } else {
            setStatusNote({ tone: 'error', text: res.message });
        }
        const body = new URLSearchParams();
        body.set('action', challengeAction);
        body.set('nonce', nonce);
        body.set('mode', mode);
        try {
            const nextRes = await fetch(ajaxUrl, { method: 'POST', credentials: 'same-origin', body });
            const json = await nextRes.json().catch(() => null);
            if (nextRes.ok && json?.success && json.data) {
                setChallenge(json.data);
                setMathAnswer('');
            }
        } catch { /* ignore */ }
    }

    const clickPrompt = clickState === 'verified'
        ? i18n.verified
        : clickState === 'verifying'
            ? i18n.verifying
            : clickState === 'error'
                ? i18n.failed
                : (i18n.clickPrompt || DEFAULT_BUNDLE.clickPrompt);

    const sliderPrompt = sliderState === 'verified'
        ? i18n.verified
        : sliderState === 'verifying'
            ? i18n.verifying
            : sliderState === 'error'
                ? i18n.failed
                : i18n.slidePrompt;

    const turnstileReady = live.turnstile_site_key !== '' && live.has_secret_key;
    const tsLang = turnstileLangCode(live.language, siteLocale);
    const activeLocaleLabel = localeLabels[activeLocale] || activeLocale;

    return (
        <div ref={rootRef} className="oyiso-captcha-preview-widget" data-oyiso-captcha-preview={live.provider}>
            <SmoothHeightStage triggerKey={`${live.provider}:${live.builtin_mode}:${live.turnstile_size}:${statusNote ? 1 : 0}`}>
            {live.provider === 'builtin' ? (
                <>
                    <div className="oyiso-captcha-preview-stage" data-theme={live.builtin_theme}>
                        <div
                            className="oyiso-captcha-field oyiso-captcha-preview-field"
                            data-oyiso-captcha-provider="builtin"
                            data-oyiso-captcha-theme={live.builtin_theme}
                            data-oyiso-captcha-accent={live.builtin_accent}
                            style={accentVars}
                        >
                            {live.builtin_mode === 'click' ? (
                                <div
                                    className="oyiso-captcha-box oyiso-captcha-click"
                                    data-oyiso-captcha-mode="click"
                                    data-state={clickState}
                                >
                                    <button
                                        type="button"
                                        className="oyiso-captcha-click-btn"
                                        data-oyiso-preview-click=""
                                        role="checkbox"
                                        aria-checked={clickState === 'verified' ? 'true' : 'false'}
                                        aria-busy={clickState === 'verifying' ? 'true' : undefined}
                                        aria-label={i18n.clickPrompt || DEFAULT_BUNDLE.clickPrompt}
                                        disabled={clickState === 'verified' || loadingChallenge}
                                        onClick={handleClickVerify}
                                    >
                                        <span className="oyiso-captcha-click-check" aria-hidden="true">
                                            <svg className="oyiso-captcha-click-spinner" width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round"><path d="M21 12a9 9 0 1 1-6.219-8.56" /></svg>
                                            <Check className="oyiso-captcha-click-tick" size={14} strokeWidth={2.8} aria-hidden="true" />
                                        </span>
                                        <span className="oyiso-captcha-click-label" aria-live="polite">{clickPrompt}</span>
                                        <span className="oyiso-captcha-click-shield" aria-hidden="true">
                                            <ShieldCheck size={16} strokeWidth={1.9} />
                                        </span>
                                    </button>
                                </div>
                            ) : live.builtin_mode === 'code' ? (
                                <div className="oyiso-captcha-box oyiso-captcha-math oyiso-captcha-code" data-oyiso-captcha-mode="code">
                                    <div className="oyiso-captcha-math-top">
                                        <span className="oyiso-captcha-math-label">{i18n.humanVerification}</span>
                                        <SettingsTooltip content={i18n.refresh}>
                                            <button
                                                type="button"
                                                className="oyiso-captcha-refresh"
                                                data-loading={loadingChallenge ? 'true' : undefined}
                                                aria-label={i18n.refresh}
                                                disabled={loadingChallenge}
                                                onClick={() => loadChallenge('code')}
                                            >
                                                <RefreshCw size={13} strokeWidth={2} aria-hidden="true" />
                                            </button>
                                        </SettingsTooltip>
                                    </div>
                                    <div className="oyiso-captcha-math-row">
                                        <div
                                            className="oyiso-captcha-math-visual oyiso-captcha-code-visual"
                                            data-oyiso-preview-code-svg=""
                                            onClick={() => !loadingChallenge && loadChallenge('code')}
                                            dangerouslySetInnerHTML={{ __html: challenge?.mode === 'code' && challenge.svg ? challenge.svg : '' }}
                                        />
                                        <input
                                            type="text"
                                            maxLength={8}
                                            autoComplete="off"
                                            autoCapitalize="characters"
                                            spellCheck={false}
                                            className="oyiso-captcha-math-input oyiso-captcha-code-input"
                                            placeholder={i18n.codePlaceholder || DEFAULT_BUNDLE.codePlaceholder}
                                            aria-label={i18n.enterCode || DEFAULT_BUNDLE.enterCode}
                                            value={mathAnswer}
                                            onChange={e => setMathAnswer(e.target.value)}
                                            onKeyDown={e => {
                                                if (e.key === 'Enter') {
                                                    e.preventDefault();
                                                    handleAnswerVerify('code');
                                                }
                                            }}
                                        />
                                    </div>
                                </div>
                            ) : live.builtin_mode === 'math' ? (
                                <div className="oyiso-captcha-box oyiso-captcha-math" data-oyiso-captcha-mode="math">
                                    <div className="oyiso-captcha-math-top">
                                        <span className="oyiso-captcha-math-label">{i18n.humanVerification}</span>
                                        <SettingsTooltip content={i18n.refresh}>
                                            <button
                                                type="button"
                                                className="oyiso-captcha-refresh"
                                                data-loading={loadingChallenge ? 'true' : undefined}
                                                aria-label={i18n.refresh}
                                                disabled={loadingChallenge}
                                                onClick={() => loadChallenge('math')}
                                            >
                                                <RefreshCw size={13} strokeWidth={2} aria-hidden="true" />
                                            </button>
                                        </SettingsTooltip>
                                    </div>
                                    <div className="oyiso-captcha-math-row">
                                        <div
                                            className="oyiso-captcha-math-visual"
                                            data-oyiso-preview-math-svg=""
                                            dangerouslySetInnerHTML={{ __html: challenge?.mode === 'math' && challenge.svg ? challenge.svg : '' }}
                                        />
                                        <input
                                            type="text"
                                            inputMode="numeric"
                                            className="oyiso-captcha-math-input"
                                            placeholder={i18n.answer}
                                            aria-label={i18n.enterResult}
                                            value={mathAnswer}
                                            onChange={e => setMathAnswer(e.target.value)}
                                            onKeyDown={e => {
                                                if (e.key === 'Enter') {
                                                    e.preventDefault();
                                                    handleAnswerVerify('math');
                                                }
                                            }}
                                        />
                                    </div>
                                </div>
                            ) : (
                                <div
                                    className="oyiso-captcha-box oyiso-captcha-slider"
                                    data-oyiso-captcha-mode="slider"
                                    data-state={sliderState}
                                >
                                    <div ref={trackRef} className="oyiso-captcha-track">
                                        <div ref={fillRef} className="oyiso-captcha-fill" />
                                        <span ref={promptRef} className="oyiso-captcha-prompt" aria-live="polite">{sliderPrompt}</span>
                                        <button
                                            ref={handleRef}
                                            type="button"
                                            className="oyiso-captcha-handle"
                                            role="slider"
                                            aria-valuemin={0}
                                            aria-valuemax={100}
                                            aria-valuenow={sliderState === 'verified' ? 100 : 0}
                                            aria-label={i18n.slidePrompt}
                                            disabled={sliderState === 'verified' || loadingChallenge}
                                            onPointerDown={handlePointerDown}
                                            onKeyDown={handleSliderKeyDown}
                                        >
                                            <ChevronRight className="oyiso-captcha-icon-arrow" size={17} strokeWidth={2.2} aria-hidden="true" />
                                            <Check className="oyiso-captcha-icon-check" size={17} strokeWidth={2.5} aria-hidden="true" />
                                        </button>
                                    </div>
                                </div>
                            )}
                        </div>
                    </div>

                    <div className="oyiso-captcha-preview-footer">
                        <div className="oyiso-captcha-preview-actions">
                            {live.builtin_mode === 'math' || live.builtin_mode === 'code' ? (
                                <SettingsButton
                                    variant="secondary"
                                    size="sm"
                                    disabled={verifying || loadingChallenge || !mathAnswer.trim()}
                                    onClick={() => handleAnswerVerify(live.builtin_mode)}
                                >
                                    测试服务端校验
                                </SettingsButton>
                            ) : (
                                <SettingsButton
                                    variant="secondary"
                                    size="sm"
                                    disabled={loadingChallenge}
                                    onClick={() => loadChallenge(live.builtin_mode)}
                                >
                                    <RotateCcw size={12.5} strokeWidth={2} aria-hidden="true" />
                                    重置体验
                                </SettingsButton>
                            )}
                            <span className="oyiso-captcha-preview-meta" data-oyiso-captcha-preview-locale={activeLocale}>
                                {activeLocaleLabel}
                            </span>
                        </div>
                        {statusNote ? (
                            <span className="oyiso-captcha-preview-status" data-tone={statusNote.tone} role="status">
                                {statusNote.text}
                            </span>
                        ) : null}
                    </div>
                </>
            ) : (
                <>
                    <div className="oyiso-captcha-preview-stage oyiso-captcha-preview-stage--turnstile" data-theme={live.turnstile_theme}>
                        <div className="oyiso-captcha-turnstile-mock" data-size={live.turnstile_size} data-theme={live.turnstile_theme}>
                            <div className="oyiso-captcha-turnstile-mock-left">
                                <span className="oyiso-captcha-turnstile-mock-check" aria-hidden="true">
                                    <ShieldCheck size={16} strokeWidth={2} />
                                </span>
                                <span className="oyiso-captcha-turnstile-mock-text">{i18n.humanVerification}</span>
                            </div>
                            <span className="oyiso-captcha-turnstile-mock-brand">Turnstile · {tsLang}</span>
                        </div>
                    </div>
                    <div className="oyiso-captcha-preview-footer">
                        <span
                            className="oyiso-captcha-preview-status"
                            data-tone={turnstileReady ? 'success' : 'warning'}
                        >
                            {turnstileReady
                                ? `密钥已就绪（主题：${live.turnstile_theme} · 尺寸：${live.turnstile_size} · 语言：${tsLang}）`
                                : '尚未填全 Site Key / Secret Key（留空期间前台自动跳过以防锁死）'}
                        </span>
                    </div>
                </>
            )}
            </SmoothHeightStage>
        </div>
    );
}
