(function () {
    'use strict';

    const cfg = window.oyisoVariationSwatches;
    if (!cfg || !cfg.settings) {
        return;
    }

    const settings = cfg.settings;
    const i18n = cfg.i18n || {};
    const productCache = new Map();
    const pendingFetches = new Map();
    const cardStateMap = new WeakMap();
    const buttonTextState = new WeakMap();

    let preloadedHydrated = false;
    // Hydrate modal product payloads preloaded in footer JSON (0ms modal open, zero images fetched until opened)
    function hydratePreloadedProducts() {
        if (preloadedHydrated) return;
        const el = document.getElementById('oyiso-swatch-preload');
        if (!el || !el.textContent) return;
        preloadedHydrated = true;
        try {
            const parsed = JSON.parse(el.textContent);
            if (parsed && typeof parsed === 'object') {
                Object.values(parsed).forEach(item => {
                    if (item && item.product_id) {
                        productCache.set(Number(item.product_id), item);
                    }
                });
            }
        } catch {
            // Ignore malformed preload payload; REST fallback still works
        }
    }

    function fetchProductData(productId) {
        hydratePreloadedProducts();
        if (productCache.has(productId)) {
            return Promise.resolve(productCache.get(productId));
        }
        if (pendingFetches.has(productId)) {
            return pendingFetches.get(productId);
        }
        const promise = fetch(`${cfg.restUrl}${productId}`, { credentials: 'same-origin' })
            .then(async res => {
                let data = null;
                try {
                    data = await res.json();
                } catch {
                    data = null;
                }
                if (!res.ok || !data || !data.product_id) {
                    throw new Error((data && data.message) || i18n.loadError || 'Unable to load product options.');
                }
                productCache.set(productId, data);
                return data;
            })
            .finally(() => {
                pendingFetches.delete(productId);
            });
        pendingFetches.set(productId, promise);
        return promise;
    }

    const MODAL_VIEW_STORAGE_KEY = 'oyiso_swatch_modal_view';
    const VALID_MODAL_VIEWS = new Set(['small', 'large', 'list']);
    const DARK_ROOT_CLASSES = [
        'dark',
        'wd-dark',
        'woodmart-dark',
        'dark-mode',
        'is-dark-theme',
        'dark-theme',
        'theme-dark',
        'color-scheme-dark',
    ];

    function getDefaultModalView() {
        return VALID_MODAL_VIEWS.has(settings.modalDefaultView) ? settings.modalDefaultView : 'small';
    }

    function readStoredModalView() {
        try {
            const val = window.localStorage ? window.localStorage.getItem(MODAL_VIEW_STORAGE_KEY) : '';
            return VALID_MODAL_VIEWS.has(val) ? val : '';
        } catch {
            return '';
        }
    }

    function writeStoredModalView(view) {
        try {
            if (window.localStorage) {
                window.localStorage.setItem(MODAL_VIEW_STORAGE_KEY, view);
            }
        } catch {
            // Ignore storage errors in private/restricted browsers
        }
    }

    let currentModalView = readStoredModalView() || getDefaultModalView();

    // -------------------------------------------------------------------------
    // 0. Adaptive light / dark surface theme detection
    // -------------------------------------------------------------------------
    function parseCssColor(raw) {
        if (!raw || typeof raw !== 'string') return null;
        const s = raw.trim().toLowerCase();
        if (!s || s === 'transparent') return null;

        let match = s.match(/^rgba?\(\s*([\d.]+)\s*[,\s]\s*([\d.]+)\s*[,\s]\s*([\d.]+)(?:\s*[,/]\s*([\d.]+%?))?\s*\)$/);
        if (match) {
            const r = parseFloat(match[1]);
            const g = parseFloat(match[2]);
            const b = parseFloat(match[3]);
            let a = 1;
            if (match[4] !== undefined) {
                a = match[4].endsWith('%') ? parseFloat(match[4]) / 100 : parseFloat(match[4]);
            }
            if ([r, g, b, a].every(Number.isFinite)) {
                return { r, g, b, a };
            }
        }

        match = s.match(/^color\(\s*srgb\s+([\d.]+)\s+([\d.]+)\s+([\d.]+)(?:\s*\/\s*([\d.]+%?))?\s*\)$/);
        if (match) {
            const r = parseFloat(match[1]) * 255;
            const g = parseFloat(match[2]) * 255;
            const b = parseFloat(match[3]) * 255;
            let a = 1;
            if (match[4] !== undefined) {
                a = match[4].endsWith('%') ? parseFloat(match[4]) / 100 : parseFloat(match[4]);
            }
            if ([r, g, b, a].every(Number.isFinite)) {
                return { r, g, b, a };
            }
        }
        return null;
    }

    function computeColorLuminance(r, g, b) {
        const lin = ch => {
            const c = Math.max(0, Math.min(255, ch)) / 255;
            return c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4);
        };
        return 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b);
    }

    function elementHasDarkClass(el) {
        if (!el || !el.classList) return false;
        for (let i = 0; i < DARK_ROOT_CLASSES.length; i++) {
            if (el.classList.contains(DARK_ROOT_CLASSES[i])) return true;
        }
        return false;
    }

    function detectSurfaceTheme(startEl) {
        const configured = settings.themeMode || 'auto';
        if (configured === 'light' || configured === 'dark') {
            return configured;
        }

        const rootEl = document.documentElement;
        const bodyEl = document.body;
        const probeStart = startEl && startEl.nodeType === 1 ? startEl : (bodyEl || rootEl);
        const getStyle = typeof window.getComputedStyle === 'function' ? window.getComputedStyle : null;

        let cur = probeStart;
        while (cur && cur.nodeType === 1) {
            if (cur !== startEl || cur === bodyEl || cur === rootEl) {
                const attrTheme = (
                    cur.getAttribute('data-theme')
                    || cur.getAttribute('data-color-scheme')
                    || cur.getAttribute('data-bs-theme')
                    || ''
                ).trim().toLowerCase();
                if (attrTheme === 'dark' || attrTheme === 'light') {
                    return attrTheme;
                }
                if ((cur === bodyEl || cur === rootEl) && elementHasDarkClass(cur)) {
                    return 'dark';
                }
                if (getStyle) {
                    const bg = parseCssColor(getStyle(cur).backgroundColor);
                    if (bg && bg.a >= 0.25) {
                        return computeColorLuminance(bg.r, bg.g, bg.b) < 0.35 ? 'dark' : 'light';
                    }
                }
            }
            cur = cur.parentElement;
        }

        if (getStyle) {
            const textSource = probeStart || bodyEl || rootEl;
            if (textSource) {
                const fg = parseCssColor(getStyle(textSource).color);
                if (fg && fg.a >= 0.25 && computeColorLuminance(fg.r, fg.g, fg.b) > 0.65) {
                    return 'dark';
                }
            }
            if (rootEl) {
                const scheme = String(getStyle(rootEl).colorScheme || '').trim().toLowerCase();
                if (scheme === 'dark') {
                    return 'dark';
                }
            }
        }

        return 'light';
    }

    function applyThemeAttr(el, theme) {
        if (!el || !theme) return;
        if (el.getAttribute('data-oyiso-theme') !== theme) {
            el.setAttribute('data-oyiso-theme', theme);
        }
    }

    function resolveTargetTheme(el) {
        const configured = settings.themeMode || 'auto';
        if (configured === 'light' || configured === 'dark') {
            return configured;
        }
        const host = closestEl(el, '[data-oyiso-theme="dark"], [data-oyiso-theme="light"]');
        if (host) {
            const val = host.getAttribute('data-oyiso-theme');
            if (val === 'dark' || val === 'light') return val;
        }
        const card = el ? findCardRoot(el) : null;
        if (card) {
            const cardSwatches = card.querySelector('.oyiso-card-swatches[data-oyiso-theme="dark"], .oyiso-card-swatches[data-oyiso-theme="light"]');
            if (cardSwatches) {
                const cardTheme = cardSwatches.getAttribute('data-oyiso-theme');
                if (cardTheme === 'dark' || cardTheme === 'light') return cardTheme;
            }
        }
        return detectSurfaceTheme(el || document.body || document.documentElement);
    }

    function syncAutoThemes(force = false) {
        const configured = settings.themeMode || 'auto';
        const isAuto = configured === 'auto';
        const pageTheme = isAuto ? detectSurfaceTheme(document.body || document.documentElement) : configured;

        const selector = force
            ? '.oyiso-card-swatches, .oyiso-swatch-field'
            : '.oyiso-card-swatches:not([data-oyiso-theme-resolved="1"]), .oyiso-swatch-field:not([data-oyiso-theme-resolved="1"])';

        document.querySelectorAll(selector).forEach(el => {
            const resolved = isAuto ? detectSurfaceTheme(el) : configured;
            applyThemeAttr(el, resolved);
            el.dataset.oyisoThemeResolved = '1';
            if (el.classList.contains('oyiso-swatch-field')) {
                const table = el.closest('table.variations');
                if (table) applyThemeAttr(table, resolved);
            }
        });

        const tip = document.getElementById('oyiso-swatch-tooltip');
        if (tip && (!tip.classList.contains('is-visible') || force)) {
            applyThemeAttr(tip, pageTheme);
        }
        const toast = document.getElementById('oyiso-swatch-toast');
        if (toast && (!toast.classList.contains('is-visible') || force)) {
            applyThemeAttr(toast, pageTheme);
        }
        const modal = document.getElementById('oyiso-swatch-modal');
        if (modal) {
            if (!modalState.open || force) {
                const nextModalTheme = modalState.open && modalState.opener
                    ? resolveTargetTheme(modalState.opener)
                    : pageTheme;
                applyThemeAttr(modal, nextModalTheme);
            }
        }
    }

    let toastTimer = null;
    let modalRequestSeq = 0;
    let modalState = {
        open: false,
        loading: false,
        error: '',
        submitting: false,
        product: null,
        selected: {},
        qty: 1,
        opener: null,
    };

    function closestEl(target, selector) {
        return target && typeof target.closest === 'function' ? target.closest(selector) : null;
    }

    function syncSwatchTooltip(btn, available, unavailable = false) {
        if (!btn || !btn.hasAttribute('data-oyiso-tooltip')) return;
        const baseLabel = btn.getAttribute('data-label') || btn.getAttribute('aria-label') || btn.getAttribute('data-value') || '';
        if (!baseLabel) return;
        if (unavailable) {
            btn.setAttribute('data-oyiso-tooltip', `${baseLabel} (${i18n.unavailable || 'Unavailable'})`);
            return;
        }
        const isOos = !available || btn.classList.contains('is-oos');
        const nextTip = isOos ? `${baseLabel} (${i18n.outOfStock || 'Out of stock'})` : baseLabel;
        btn.setAttribute('data-oyiso-tooltip', nextTip);
    }

    function escHtml(str) {
        return String(str ?? '')
            .replace(/&/g, '&amp;')
            .replace(/</g, '&lt;')
            .replace(/>/g, '&gt;')
            .replace(/"/g, '&quot;')
            .replace(/'/g, '&#39;');
    }

    function escapeSelector(val) {
        if (window.CSS && typeof window.CSS.escape === 'function') {
            return window.CSS.escape(val);
        }
        return String(val).replace(/["\\]/g, '\\$&');
    }

    function formatAttrLabel(label) {
        const clean = String(label ?? '').trim().replace(/[:：\s]+$/, '');
        return clean ? `${clean}:` : '';
    }

    // Scroll lock using overflow:hidden + scrollbar-gutter:stable so window.scrollY never resets
    // (prevents theme sticky headers from replaying collapse animations on modal close) and page never shifts horizontally.
    // While open, guard modal touchmove on non-scrollable surfaces so iOS Safari cannot rubber-band scroll behind the sheet.
    let scrollLocked = false;
    let modalTopCleanupTimer = null;
    let modalTouchGuardRoot = null;

    function onModalGuardTouchMove(e) {
        if (!modalState.open || sheetDrag) return;
        const bodyEl = closestEl(e.target, '.oyiso-swatch-modal__body');
        if (bodyEl) {
            const vp = modalScrollbar && typeof modalScrollbar.elements === 'function'
                ? modalScrollbar.elements().viewport
                : (bodyEl.querySelector('[data-overlayscrollbars-viewport]') || bodyEl);
            if (vp && vp.scrollHeight > vp.clientHeight + 1) {
                return;
            }
        }
        if (e.cancelable) {
            e.preventDefault();
        }
    }

    function bindModalTouchScrollGuard() {
        const root = document.getElementById('oyiso-swatch-modal');
        if (!root || modalTouchGuardRoot === root) return;
        unbindModalTouchScrollGuard();
        modalTouchGuardRoot = root;
        root.addEventListener('touchmove', onModalGuardTouchMove, { passive: false });
    }

    function unbindModalTouchScrollGuard() {
        if (!modalTouchGuardRoot) return;
        modalTouchGuardRoot.removeEventListener('touchmove', onModalGuardTouchMove);
        modalTouchGuardRoot = null;
    }

    function lockPageScroll() {
        clearTimeout(modalTopCleanupTimer);
        modalTopCleanupTimer = null;
        bindModalTouchScrollGuard();
        if (scrollLocked) return;
        const html = document.documentElement;
        const scrollbarW = html.clientWidth > 0
            ? Math.max(0, Math.round((window.innerWidth || 0) - html.clientWidth))
            : 0;
        const adminBar = document.getElementById('wpadminbar');
        const adminBarBottom = adminBar ? Math.max(0, Math.round(adminBar.getBoundingClientRect().bottom)) : 0;
        html.style.setProperty('--oyiso-modal-top', `${adminBarBottom}px`);

        scrollLocked = true;
        if (scrollbarW > 0) {
            html.style.setProperty('--oyiso-scrollbar-w', `${scrollbarW}px`);
            html.classList.add('oyiso-swatch-scroll-lock');
        } else {
            html.classList.add('oyiso-swatch-scroll-lock-no-bar');
        }
    }

    function unlockPageScroll() {
        unbindModalTouchScrollGuard();
        if (!scrollLocked) return;
        const html = document.documentElement;
        scrollLocked = false;
        html.classList.remove('oyiso-swatch-scroll-lock', 'oyiso-swatch-scroll-lock-no-bar');
        html.style.removeProperty('--oyiso-scrollbar-w');
        // Keep --oyiso-modal-top steady until the modal exit animation finishes so the dialog never jumps upward on close
        clearTimeout(modalTopCleanupTimer);
        modalTopCleanupTimer = setTimeout(() => {
            modalTopCleanupTimer = null;
            if (!modalState.open) {
                html.style.removeProperty('--oyiso-modal-top');
            }
        }, 280);
    }

    // -------------------------------------------------------------------------
    // 1. Body-level floating tooltip (contained, cached, rAF-coalesced hover glide)
    // -------------------------------------------------------------------------
    let tipHideTimer = null;
    let tipTouchTimer = null;
    let tipActiveEl = null;
    let tipElCache = null;
    let tipSizerCache = null;
    let tipCurrentTextEl = null;
    let tipLeavingTextEl = null;
    let tipLeavingTimer = null;
    let tipPendingTarget = null;
    let tipHoverRaf = 0;
    let tipLastW = -1;
    let tipLastH = -1;
    let tipLastX = NaN;
    let tipLastY = NaN;
    let tipAdminBarOffset = null;
    const tipSizeCache = new Map();
    let tipCacheViewportNarrow = typeof window.innerWidth === 'number' && window.innerWidth < 280;
    let lastPointerType = 'mouse';

    document.addEventListener('pointerdown', e => {
        lastPointerType = e.pointerType || 'mouse';
        if (tipActiveEl && !closestEl(e.target, '[data-oyiso-tooltip]')) {
            hideTooltip(true);
        }
    }, true);

    function isTouchInteraction() {
        return lastPointerType === 'touch'
            || (window.matchMedia && window.matchMedia('(hover: none) and (pointer: coarse)').matches);
    }

    function getTooltipEl() {
        if (tipElCache && tipElCache.isConnected) {
            return tipElCache;
        }
        let el = document.getElementById('oyiso-swatch-tooltip');
        if (!el) {
            el = document.createElement('div');
            el.id = 'oyiso-swatch-tooltip';
            el.className = 'oyiso-swatch-tooltip';
            el.setAttribute('role', 'tooltip');
            el.setAttribute('aria-hidden', 'true');
            el.setAttribute('data-oyiso-theme', resolveTargetTheme(document.body || document.documentElement));
            document.body.appendChild(el);
        }
        tipElCache = el;
        return el;
    }

    function getTooltipSizer() {
        if (tipSizerCache && tipSizerCache.isConnected) {
            return tipSizerCache;
        }
        let sizer = document.getElementById('oyiso-swatch-tooltip-sizer');
        if (!sizer) {
            sizer = document.createElement('div');
            sizer.id = 'oyiso-swatch-tooltip-sizer';
            sizer.className = 'oyiso-swatch-tooltip-sizer';
            sizer.setAttribute('aria-hidden', 'true');
            document.body.appendChild(sizer);
        }
        tipSizerCache = sizer;
        return sizer;
    }

    function getVisibleViewport() {
        const docEl = document.documentElement;
        const docW = docEl && docEl.clientWidth > 0 ? docEl.clientWidth : 0;
        const docH = docEl && docEl.clientHeight > 0 ? docEl.clientHeight : 0;
        const winW = window.innerWidth || 0;
        const winH = window.innerHeight || 0;
        const vv = window.visualViewport;
        const vvW = vv && vv.width > 0 ? vv.width : 0;
        const vvH = vv && vv.height > 0 ? vv.height : 0;
        const widths = [docW, vvW, winW].filter(n => n > 0);
        const heights = [docH, vvH, winH].filter(n => n > 0);
        return {
            width: widths.length ? Math.min(...widths) : 0,
            height: heights.length ? Math.min(...heights) : 0,
        };
    }

    function measureTooltipSize(text, tip) {
        const vpW = getVisibleViewport().width;
        const isNarrow = vpW > 0 && vpW < 280;
        if (isNarrow !== tipCacheViewportNarrow) {
            tipCacheViewportNarrow = isNarrow;
            tipSizeCache.clear();
        }
        const cached = tipSizeCache.get(text);
        if (cached) {
            return cached;
        }
        const sizer = getTooltipSizer();
        if (sizer.textContent !== text) {
            sizer.textContent = text;
        }
        const sRect = sizer.getBoundingClientRect();
        let w = Math.ceil(sRect.width || sizer.offsetWidth || 0);
        let h = Math.ceil(sRect.height || sizer.offsetHeight || 0);
        if (w > 0) {
            w += 1; // Prevent subpixel wrapping at fractional DPI scales
            const size = { width: w, height: h };
            if (tipSizeCache.size > 256) tipSizeCache.clear();
            tipSizeCache.set(text, size);
            return size;
        }
        // Fallback for headless/test environments without layout engine
        const tRect = tip.getBoundingClientRect();
        w = Math.ceil(tRect.width || tip.offsetWidth || 0);
        h = Math.ceil(tRect.height || tip.offsetHeight || 0);
        return { width: w, height: h };
    }

    function getAdminBarOffset() {
        if (tipAdminBarOffset !== null) {
            return tipAdminBarOffset;
        }
        const bar = document.getElementById('wpadminbar');
        if (!bar) {
            tipAdminBarOffset = 0;
            return 0;
        }
        const style = window.getComputedStyle ? window.getComputedStyle(bar) : null;
        if (style && style.position !== 'fixed') {
            tipAdminBarOffset = 0;
            return 0;
        }
        const rect = bar.getBoundingClientRect();
        tipAdminBarOffset = rect.bottom > 0 && rect.top <= 1 ? Math.ceil(rect.bottom) : 0;
        return tipAdminBarOffset;
    }

    window.addEventListener('resize', () => {
        tipAdminBarOffset = null;
        if (typeof window.innerWidth === 'number' && window.innerWidth < 280) {
            tipSizeCache.clear();
        }
    }, { passive: true });

    if (document.fonts && document.fonts.ready && typeof document.fonts.ready.then === 'function') {
        document.fonts.ready.then(() => {
            tipSizeCache.clear();
        }).catch(() => {});
    }

    function computeTooltipPosition(target, size) {
        const rect = target.getBoundingClientRect();
        const vp = getVisibleViewport();
        const tipWidth = size.width;
        const tipHeight = size.height;
        const pad = 8;
        const topMin = pad + getAdminBarOffset();
        let left = rect.left + rect.width / 2 - tipWidth / 2;
        if (vp.width > 0) {
            const maxLeft = Math.max(pad, vp.width - tipWidth - pad);
            left = Math.max(pad, Math.min(maxLeft, left));
        } else {
            left = Math.max(pad, left);
        }
        let top = rect.top - tipHeight - 8;
        if (top < topMin) {
            top = rect.bottom + 8;
        }
        if (vp.height > 0 && top + tipHeight > vp.height - pad) {
            top = Math.max(topMin, vp.height - tipHeight - pad);
        }
        return { x: Math.round(left), y: Math.round(top) };
    }

    function createTooltipTextNode(text, widthPx, entering) {
        const span = document.createElement('span');
        span.className = entering ? 'oyiso-swatch-tooltip__text is-entering' : 'oyiso-swatch-tooltip__text';
        if (widthPx > 0) {
            span.style.width = `${widthPx}px`;
        }
        span.textContent = text;
        return span;
    }

    function applyTooltipBox(tip, size, pos) {
        if (size.width > 0 && size.width !== tipLastW) {
            tip.style.width = `${size.width}px`;
            tipLastW = size.width;
        }
        if (size.height > 0 && size.height !== tipLastH) {
            tip.style.height = `${size.height}px`;
            tipLastH = size.height;
        }
        if (pos.x !== tipLastX) {
            tip.style.setProperty('--oyiso-tip-x', `${pos.x}px`);
            tipLastX = pos.x;
        }
        if (pos.y !== tipLastY) {
            tip.style.setProperty('--oyiso-tip-y', `${pos.y}px`);
            tipLastY = pos.y;
        }
    }

    function showTooltip(target, autoHideMs = 0) {
        if (!settings.showTooltip) return;
        const text = target && target.getAttribute('data-oyiso-tooltip');
        if (!text) return;

        clearTimeout(tipHideTimer);
        tipHideTimer = null;
        clearTimeout(tipTouchTimer);
        tipTouchTimer = null;

        const tip = getTooltipEl();
        applyThemeAttr(tip, resolveTargetTheme(target));
        const wasVisible = tip.classList.contains('is-visible');
        const prevText = tip.dataset.oyisoTipText || '';
        const textChanged = prevText !== text;
        tipActiveEl = target;
        tip.dataset.oyisoTipText = text;

        const size = measureTooltipSize(text, tip);
        const pos = computeTooltipPosition(target, size);

        if (!wasVisible) {
            // Initial enter: snap size & position immediately, then fade + rise in cleanly
            clearTimeout(tipLeavingTimer);
            tipLeavingTimer = null;
            tipLeavingTextEl = null;
            tip.classList.add('is-instant');
            const node = createTooltipTextNode(text, size.width, false);
            tip.textContent = '';
            tip.appendChild(node);
            tipCurrentTextEl = node;
            applyTooltipBox(tip, size, pos);
            void tip.offsetWidth;
            tip.classList.remove('is-instant');
            tip.classList.add('is-visible');
        } else {
            // Already visible: fluidly morph position & pill size, cross-fading text without forced reflows
            if (textChanged) {
                clearTimeout(tipLeavingTimer);
                tipLeavingTimer = null;
                if (tipLeavingTextEl && tipLeavingTextEl.parentNode) {
                    tipLeavingTextEl.remove();
                }
                const outgoing = tipCurrentTextEl;
                if (outgoing && outgoing.parentNode === tip) {
                    outgoing.classList.remove('is-entering');
                    outgoing.classList.add('is-leaving');
                    tipLeavingTextEl = outgoing;
                    tipLeavingTimer = setTimeout(() => {
                        tipLeavingTimer = null;
                        if (outgoing.parentNode) outgoing.remove();
                        if (tipLeavingTextEl === outgoing) tipLeavingTextEl = null;
                    }, 120);
                } else {
                    tipLeavingTextEl = null;
                }

                const incoming = createTooltipTextNode(text, size.width, true);
                tip.appendChild(incoming);
                tipCurrentTextEl = incoming;
            } else if (tipCurrentTextEl && size.width > 0) {
                const nextW = `${size.width}px`;
                if (tipCurrentTextEl.style.width !== nextW) {
                    tipCurrentTextEl.style.width = nextW;
                }
            }

            applyTooltipBox(tip, size, pos);
        }

        tip.setAttribute('aria-hidden', 'false');

        if (autoHideMs > 0) {
            tipTouchTimer = setTimeout(() => {
                tipTouchTimer = null;
                hideTooltip(true);
            }, autoHideMs);
        }
    }

    function scheduleTooltipShow(target) {
        if (!target) return;
        const tip = tipElCache;
        const text = target.getAttribute('data-oyiso-tooltip') || '';
        // Skip redundant pointerover bubbles inside the same swatch (button -> span -> img) once measured
        if (
            target === tipActiveEl
            && tip
            && tip.classList.contains('is-visible')
            && tip.dataset.oyisoTipText === text
            && tipLastW > 0
        ) {
            clearTimeout(tipHideTimer);
            tipHideTimer = null;
            return;
        }
        tipPendingTarget = target;
        if (!tipHoverRaf) {
            if (typeof window.requestAnimationFrame === 'function') {
                let ran = false;
                const id = window.requestAnimationFrame(() => {
                    ran = true;
                    tipHoverRaf = 0;
                    const next = tipPendingTarget;
                    tipPendingTarget = null;
                    if (next && next.isConnected) {
                        showTooltip(next);
                    }
                });
                tipHoverRaf = ran ? 0 : (id || 1);
            } else {
                const next = tipPendingTarget;
                tipPendingTarget = null;
                showTooltip(next);
            }
        }
    }

    function hideTooltip(immediate) {
        clearTimeout(tipHideTimer);
        tipHideTimer = null;
        clearTimeout(tipTouchTimer);
        tipTouchTimer = null;
        tipPendingTarget = null;
        if (tipHoverRaf && typeof window.cancelAnimationFrame === 'function') {
            window.cancelAnimationFrame(tipHoverRaf);
        }
        tipHoverRaf = 0;
        tipActiveEl = null;

        const tip = (tipElCache && tipElCache.isConnected) ? tipElCache : document.getElementById('oyiso-swatch-tooltip');
        if (!tip) return;

        if (immediate) {
            tip.classList.remove('is-visible');
            tip.setAttribute('aria-hidden', 'true');
            return;
        }

        tipHideTimer = setTimeout(() => {
            tipHideTimer = null;
            if (!tipActiveEl) {
                tip.classList.remove('is-visible');
                tip.setAttribute('aria-hidden', 'true');
            }
        }, 90);
    }

    function handleSwatchClickTooltip(swatch) {
        if (!swatch || !swatch.getAttribute('data-oyiso-tooltip')) return;
        if (isTouchInteraction()) {
            // Keep tooltip visible briefly on touch devices so mobile users can read the tapped option name
            showTooltip(swatch, 1800);
        } else {
            // Desktop: keep tooltip visible while hovered; re-align after layout/modal height transitions
            showTooltip(swatch);
            requestAnimationFrame(() => {
                if (tipActiveEl === swatch && (!swatch.matches || swatch.matches(':hover'))) {
                    showTooltip(swatch);
                }
            });
            setTimeout(() => {
                if (tipActiveEl === swatch && (!swatch.matches || swatch.matches(':hover'))) {
                    showTooltip(swatch);
                }
            }, 260);
        }
    }

    document.addEventListener('pointerover', e => {
        if (e.pointerType === 'touch') return;
        lastPointerType = e.pointerType || 'mouse';
        const btn = closestEl(e.target, '[data-oyiso-tooltip]');
        if (btn) {
            scheduleTooltipShow(btn);
            if (btn.hasAttribute('data-oyiso-swatch-trigger')) {
                const pid = parseInt(btn.getAttribute('data-oyiso-swatch-trigger') || '0', 10);
                if (pid > 0) {
                    hydratePreloadedProducts();
                    if (!productCache.has(pid) && !pendingFetches.has(pid)) {
                        fetchProductData(pid).catch(() => {});
                    }
                }
            }
            return;
        }
        const trigger = closestEl(e.target, '[data-oyiso-swatch-trigger]');
        if (trigger) {
            const pid = parseInt(trigger.getAttribute('data-oyiso-swatch-trigger') || '0', 10);
            if (pid > 0) {
                hydratePreloadedProducts();
                if (!productCache.has(pid) && !pendingFetches.has(pid)) {
                    fetchProductData(pid).catch(() => {});
                }
            }
        }
    });
    document.addEventListener('pointerout', e => {
        if (e.pointerType === 'touch' || (!tipActiveEl && !tipPendingTarget)) return;
        const btn = closestEl(e.target, '[data-oyiso-tooltip]');
        const stillInside = Boolean(btn && e.relatedTarget && e.relatedTarget.nodeType && btn.contains(e.relatedTarget));
        if (btn && !stillInside) {
            hideTooltip(false);
        }
    });
    let suppressFocusTooltip = false;

    document.addEventListener('focusin', e => {
        if (isTouchInteraction() || suppressFocusTooltip) return;
        const btn = closestEl(e.target, '[data-oyiso-tooltip]');
        if (!btn) return;
        if (document.activeElement === btn) {
            try {
                if (btn.matches && !btn.matches(':focus-visible') && lastPointerType === 'mouse') {
                    return;
                }
            } catch {
                // Older browsers without :focus-visible
            }
        }
        showTooltip(btn);
    });
    document.addEventListener('focusout', e => {
        if (isTouchInteraction() || !tipActiveEl) return;
        if (tipActiveEl && tipActiveEl.matches && tipActiveEl.matches(':hover')) return;
        if (closestEl(e.target, '[data-oyiso-tooltip]')) hideTooltip(true);
    });
    window.addEventListener('scroll', () => {
        tipAdminBarOffset = null;
        if (tipActiveEl || tipHideTimer || tipTouchTimer || tipPendingTarget) {
            hideTooltip(true);
        }
    }, { capture: true, passive: true });

    // -------------------------------------------------------------------------
    // 2. Subtle toast notification
    // -------------------------------------------------------------------------
    const TOAST_CLOSE_ICON_SVG = '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M18 6 6 18"/><path d="m6 6 12 12"/></svg>';

    function hideToast() {
        clearTimeout(toastTimer);
        toastTimer = null;
        const el = document.getElementById('oyiso-swatch-toast');
        if (el) el.classList.remove('is-visible');
    }

    function showToast(message, showCartLink) {
        let el = document.getElementById('oyiso-swatch-toast');
        if (!el) {
            el = document.createElement('div');
            el.id = 'oyiso-swatch-toast';
            el.className = 'oyiso-swatch-toast';
            el.setAttribute('role', 'status');
            el.setAttribute('aria-live', 'polite');
            el.setAttribute('data-oyiso-theme', resolveTargetTheme(document.body || document.documentElement));
            document.body.appendChild(el);
        } else {
            const modal = document.getElementById('oyiso-swatch-modal');
            const themeSource = (modal && modalState.open) ? modal : (document.body || document.documentElement);
            applyThemeAttr(el, resolveTargetTheme(themeSource));
        }
        const link = showCartLink && cfg.cartUrl
            ? ` <a href="${escHtml(cfg.cartUrl)}" data-oyiso-toast-cart>${escHtml(i18n.viewCart || 'View cart')}</a>`
            : '';
        const closeBtn = `<button type="button" class="oyiso-swatch-toast__close" data-oyiso-toast-close aria-label="${escHtml(i18n.close || 'Close')}">${TOAST_CLOSE_ICON_SVG}</button>`;
        el.innerHTML = `<span>${escHtml(message)}</span>${link}${closeBtn}`;
        el.classList.add('is-visible');
        clearTimeout(toastTimer);
        toastTimer = setTimeout(() => {
            hideToast();
        }, 2800);
    }

    // -------------------------------------------------------------------------
    // 3. Variation matching & availability helpers
    // -------------------------------------------------------------------------
    function variationMatches(variationAttrs, selection) {
        const keys = Object.keys(selection);
        for (let i = 0; i < keys.length; i++) {
            const k = keys[i];
            const wanted = selection[k];
            if (!wanted) continue;
            const actual = variationAttrs[k] || '';
            // Empty string on a WC variation means "Any <attribute>"
            if (actual !== '' && actual !== wanted) {
                return false;
            }
        }
        return true;
    }

    function findExactVariation(variations, attributes, selection) {
        for (let i = 0; i < attributes.length; i++) {
            if (!selection[attributes[i].key]) {
                return null;
            }
        }
        for (let i = 0; i < variations.length; i++) {
            if (variationMatches(variations[i].attributes || variations[i].attrs || {}, selection)) {
                return variations[i];
            }
        }
        return null;
    }

    function isVariationReady(v) {
        return Boolean(v && v.in_stock !== false && v.is_purchasable !== false && v.purchasable !== false);
    }

    function getTermStatus(variations, attrKey, termSlug, currentSelection) {
        const probe = Object.assign({}, currentSelection, { [attrKey]: termSlug });
        let hasAnyMatch = false;
        for (let i = 0; i < variations.length; i++) {
            const v = variations[i];
            const attrs = v.attributes || v.attrs || {};
            if (!variationMatches(attrs, probe)) continue;
            hasAnyMatch = true;
            const ok = isVariationReady(v);
            const attrKeys = Object.keys(attrs);
            if (attrKeys.length > 0 && attrKeys.every(k => Boolean(probe[k]))) {
                return ok ? 'available' : 'oos';
            }
            if (ok) {
                return 'available';
            }
        }
        return hasAnyMatch ? 'oos' : 'unavailable';
    }

    function isTermAvailable(variations, attrKey, termSlug, currentSelection) {
        return getTermStatus(variations, attrKey, termSlug, currentSelection) === 'available';
    }

    // -------------------------------------------------------------------------
    // 4. Single product page swatches (sync with WC native variations form)
    // -------------------------------------------------------------------------
    function syncSingleForm(form) {
        if (!form) return;
        const fields = form.querySelectorAll('.oyiso-swatch-field');
        let hasAnySelection = false;
        fields.forEach(field => {
            const select = field.querySelector('select');
            const group = field.querySelector('.oyiso-swatches');
            if (!select || !group) return;

            const currentVal = select.value || '';
            if (currentVal !== '') {
                hasAnySelection = true;
            }
            const enabledOptions = new Set();
            Array.from(select.options).forEach(opt => {
                if (opt.value !== '' && !opt.disabled) {
                    enabledOptions.add(opt.value);
                }
            });

            let selectedLabel = '';
            group.querySelectorAll('.oyiso-swatch').forEach(btn => {
                const val = btn.getAttribute('data-value') || '';
                const isSelected = currentVal !== '' && val === currentVal;
                const isAvailable = enabledOptions.has(val);
                btn.classList.toggle('is-selected', isSelected);
                btn.classList.toggle('is-unavailable', !isAvailable);
                btn.setAttribute('aria-checked', isSelected ? 'true' : 'false');
                btn.disabled = !isAvailable;
                syncSwatchTooltip(btn, isAvailable);
                if (isSelected) {
                    selectedLabel = btn.getAttribute('data-label') || val;
                }
            });

            const row = field.closest('tr');
            const labelCell = row ? row.querySelector('th.label label, td.label label') : null;
            if (labelCell) {
                if (labelCell.dataset.oyisoColonized !== '1') {
                    labelCell.dataset.oyisoColonized = '1';
                    const existingBadge = labelCell.querySelector('.oyiso-swatch-selected-label');
                    let baseText = '';
                    Array.from(labelCell.childNodes).forEach(node => {
                        if (node === existingBadge) return;
                        if (node.nodeType === 3) {
                            baseText += node.textContent || '';
                            node.remove();
                        }
                    });
                    const formatted = formatAttrLabel(baseText);
                    if (formatted) {
                        const nameEl = document.createElement('span');
                        nameEl.className = 'oyiso-swatch-attr-name';
                        nameEl.textContent = formatted;
                        labelCell.insertBefore(nameEl, labelCell.firstChild);
                    }
                }

                if (settings.singleShowSelected) {
                    let badge = labelCell.querySelector('.oyiso-swatch-selected-label');
                    if (!badge) {
                        badge = document.createElement('span');
                        badge.className = 'oyiso-swatch-selected-label';
                        labelCell.appendChild(badge);
                    }
                    badge.textContent = selectedLabel || '';
                }
            }
        });

        const table = form.querySelector('table.variations');
        if (table) {
            table.classList.toggle('oyiso-has-selection', hasAnySelection);
        }
    }

    function initSingleProductForms() {
        const forms = document.querySelectorAll('form.variations_form:not([data-oyiso-swatches-bound="1"])');
        forms.forEach(form => {
            form.dataset.oyisoSwatchesBound = '1';

            const table = form.querySelector('table.variations');
            if (table && table.querySelector('.oyiso-swatch-field')) {
                table.classList.add('oyiso-variations-table');
            }

            // Prevent clicking <label for="pa_xxx"> from focusing/opening the hidden native <select>
            form.addEventListener('click', e => {
                const label = closestEl(e.target, 'th.label label[for], td.label label[for]');
                if (!label) return;
                const row = label.closest('tr');
                if (row && row.querySelector('.oyiso-swatch-field')) {
                    e.preventDefault();
                }
            });

            syncSingleForm(form);

            form.addEventListener('change', e => {
                if (e.target && e.target.tagName === 'SELECT') {
                    syncSingleForm(form);
                }
            });

            if (window.jQuery) {
                const $form = window.jQuery(form);
                $form.on('woocommerce_update_variation_values check_variations reset_data found_variation', () => {
                    syncSingleForm(form);
                });
            }
        });
    }

    document.addEventListener('click', e => {
        const swatch = closestEl(e.target, '.oyiso-swatches--single .oyiso-swatch');
        if (!swatch || swatch.disabled) return;
        e.preventDefault();
        handleSwatchClickTooltip(swatch);

        const field = swatch.closest('.oyiso-swatch-field');
        const select = field ? field.querySelector('select') : null;
        if (!select) return;

        const form = field.closest('form.variations_form');
        if (form && form.dataset.oyisoSwatchesBound !== '1') {
            initSingleProductForms();
        }

        const val = swatch.getAttribute('data-value') || '';
        const nextVal = select.value === val ? '' : val;
        select.value = nextVal;

        if (window.jQuery) {
            window.jQuery(select).trigger('change');
        } else {
            select.dispatchEvent(new Event('change', { bubbles: true }));
        }
        syncSingleForm(form);
    });

    // -------------------------------------------------------------------------
    // 5. Product Card helpers (image swap, price preview, hybrid + inline)
    // -------------------------------------------------------------------------
    function findCardRoot(el) {
        return el.closest('li.product, .wc-block-product, .product-grid-item, .wd-product, .elementor-grid-item, article.product, .product');
    }

    function findCardImage(card) {
        if (!card) return null;
        const preferred = card.querySelector('.wc-block-components-product-image img, .woocommerce-loop-product__link img, .product-element-top img, .attachment-woocommerce_thumbnail, img.wp-post-image');
        if (preferred && !preferred.closest('.oyiso-swatches, .oyiso-card-swatches')) {
            return preferred;
        }
        const imgs = card.querySelectorAll('img');
        for (let i = 0; i < imgs.length; i++) {
            if (!imgs[i].closest('.oyiso-swatches, .oyiso-card-swatches')) {
                return imgs[i];
            }
        }
        return null;
    }

    function findCardPrice(card) {
        if (!card) return null;
        return card.querySelector('.wc-block-components-product-price, span.price, .price');
    }

    function findCardButton(card, productId) {
        if (!card) return null;
        return card.querySelector(`[data-oyiso-swatch-trigger="${productId}"]:not(.oyiso-swatch--more)`)
            || card.querySelector('.add_to_cart_button, .wp-block-button__link');
    }

    function findButtonTextNode(btn) {
        const preferred = btn.querySelector('.wd-action-text, .elementor-button-text, .button-text, .btn-text');
        const roots = preferred ? [preferred, btn] : [btn];
        for (let r = 0; r < roots.length; r++) {
            const root = roots[r];
            const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
            let node;
            while ((node = walker.nextNode())) {
                if (node.nodeValue && node.nodeValue.trim() !== '') {
                    return node;
                }
            }
        }
        return null;
    }

    function setCardButtonLabel(btn, text) {
        if (!btn) return;
        let state = buttonTextState.get(btn);
        if (!state || (state.node && !state.node.isConnected)) {
            const node = findButtonTextNode(btn);
            state = node
                ? { node, origText: node.nodeValue }
                : { node: null, origText: btn.textContent };
            buttonTextState.set(btn, state);
        }
        if (state.node) {
            state.node.nodeValue = text;
        } else {
            btn.textContent = text;
        }
    }

    function restoreCardButtonLabel(btn) {
        if (!btn) return;
        const state = buttonTextState.get(btn);
        if (!state) return;
        if (state.node && state.node.isConnected) {
            state.node.nodeValue = state.origText;
        } else {
            btn.textContent = state.origText;
        }
    }

    function swapCardImage(card, src, srcset, sizes) {
        if (!settings.cardUpdateImage || !card) return;
        const img = findCardImage(card);
        if (!img) return;

        if (!('oyisoOrigSrc' in img.dataset)) {
            img.dataset.oyisoOrigSrc = img.getAttribute('src') || '';
            img.dataset.oyisoOrigSrcset = img.getAttribute('srcset') || '';
            img.dataset.oyisoOrigSizes = img.getAttribute('sizes') || '';
        }

        const picture = typeof img.closest === 'function' ? img.closest('picture') : null;
        const sources = picture ? Array.from(picture.querySelectorAll('source')) : [];
        sources.forEach(source => {
            if (!('oyisoOrigSrcset' in source.dataset)) {
                source.dataset.oyisoOrigSrcset = source.getAttribute('srcset') || '';
            }
        });

        if (!src) {
            img.setAttribute('src', img.dataset.oyisoOrigSrc);
            if (img.dataset.oyisoOrigSrcset) img.setAttribute('srcset', img.dataset.oyisoOrigSrcset);
            else img.removeAttribute('srcset');
            if (img.dataset.oyisoOrigSizes) img.setAttribute('sizes', img.dataset.oyisoOrigSizes);
            else img.removeAttribute('sizes');
            sources.forEach(source => {
                if (source.dataset.oyisoOrigSrcset) source.setAttribute('srcset', source.dataset.oyisoOrigSrcset);
                else source.removeAttribute('srcset');
            });
            return;
        }

        sources.forEach(source => {
            source.removeAttribute('srcset');
        });
        img.setAttribute('src', src);
        if (srcset) img.setAttribute('srcset', srcset);
        else img.removeAttribute('srcset');
        if (sizes) img.setAttribute('sizes', sizes);
        else img.removeAttribute('sizes');
    }

    function swapCardPrice(card, priceHtml) {
        if (!card) return;
        const priceEl = findCardPrice(card);
        if (!priceEl) return;
        if (!('oyisoOrigHtml' in priceEl.dataset)) {
            priceEl.dataset.oyisoOrigHtml = priceEl.innerHTML;
        }
        priceEl.innerHTML = priceHtml || priceEl.dataset.oyisoOrigHtml;
    }

    function getInlineCardState(container) {
        let st = cardStateMap.get(container);
        if (!st) {
            let variations = [];
            try {
                variations = JSON.parse(container.getAttribute('data-oyiso-variations') || '[]');
            } catch {
                variations = [];
            }
            const attributes = Array.from(container.querySelectorAll('[data-oyiso-inline-attr]')).map(row => ({
                key: row.getAttribute('data-oyiso-inline-attr') || '',
            }));
            const selected = {};
            container.querySelectorAll('.oyiso-swatches--card-inline .oyiso-swatch.is-selected').forEach(btn => {
                const group = btn.closest('.oyiso-swatches');
                if (group) selected[group.getAttribute('data-oyiso-attr')] = btn.getAttribute('data-value') || '';
            });
            st = {
                productId: parseInt(container.getAttribute('data-oyiso-card-swatches') || '0', 10),
                variations,
                attributes,
                selected,
                matched: null,
            };
            cardStateMap.set(container, st);
        }
        return st;
    }

    function syncInlineCard(container) {
        const st = getInlineCardState(container);
        const card = findCardRoot(container);

        container.querySelectorAll('[data-oyiso-inline-attr]').forEach(row => {
            const attrKey = row.getAttribute('data-oyiso-inline-attr') || '';
            const curVal = st.selected[attrKey] || '';
            let label = '';

            row.querySelectorAll('.oyiso-swatch[data-value]').forEach(btn => {
                const val = btn.getAttribute('data-value') || '';
                const isSelected = curVal !== '' && val === curVal;
                const status = getTermStatus(st.variations, attrKey, val, st.selected);
                const isOos = status === 'oos';
                const isUnavailable = status === 'unavailable';
                const isHiddenOos = isOos && settings.oosBehavior === 'hide';
                btn.classList.toggle('is-selected', isSelected);
                btn.classList.toggle('is-oos', isOos);
                btn.classList.toggle('is-unavailable', isUnavailable);
                btn.setAttribute('aria-checked', isSelected ? 'true' : 'false');
                btn.disabled = isUnavailable || isHiddenOos;
                syncSwatchTooltip(btn, status === 'available', isUnavailable);
                if (isSelected) label = btn.getAttribute('data-label') || val;
            });

            const labelEl = row.querySelector('[data-oyiso-selected-label]');
            if (labelEl) labelEl.textContent = label;
        });

        const matched = findExactVariation(st.variations, st.attributes, st.selected);
        st.matched = matched && isVariationReady(matched) ? matched : null;

        if (matched) {
            if (matched.image) swapCardImage(card, matched.image, matched.srcset, matched.sizes);
            swapCardPrice(card, matched.price_html || '');
        } else if (card) {
            const priceEl = findCardPrice(card);
            if (priceEl && ('oyisoOrigHtml' in priceEl.dataset)) {
                swapCardPrice(card, '');
            }
        }

        const cta = findCardButton(card, st.productId);
        if (cta) {
            if (st.matched) {
                setCardButtonLabel(cta, i18n.addToCart || 'Add to cart');
                cta.dataset.oyisoReady = '1';
            } else {
                restoreCardButtonLabel(cta);
                cta.dataset.oyisoReady = '0';
            }
        }
    }

    function clearHybridCardSelection(container, group) {
        if (!container || !group) return;
        const card = findCardRoot(container);
        const productId = parseInt(container.getAttribute('data-oyiso-card-swatches') || '0', 10);
        const cta = findCardButton(card, productId);
        group.querySelectorAll('.oyiso-swatch[data-value]').forEach(btn => {
            btn.classList.remove('is-selected');
            btn.setAttribute('aria-checked', 'false');
        });
        delete container.dataset.oyisoPreselectAttr;
        delete container.dataset.oyisoPreselectVal;
        delete container.dataset.oyisoReadyVariationId;
        swapCardImage(card, '', '', '');
        swapCardPrice(card, '');
        if (cta) {
            restoreCardButtonLabel(cta);
            cta.dataset.oyisoReady = '0';
        }
    }

    function clearInlineAttrSelection(container, group) {
        if (!container || !group) return;
        const card = findCardRoot(container);
        const st = getInlineCardState(container);
        const attrKey = group.getAttribute('data-oyiso-attr') || '';
        if (!attrKey || !st.selected[attrKey]) return;
        st.selected[attrKey] = '';
        const fallbackSelected = Array.from(container.querySelectorAll('.oyiso-swatch[data-value][data-image]')).find(btn => {
            const g = btn.closest('.oyiso-swatches');
            const k = g ? g.getAttribute('data-oyiso-attr') || '' : '';
            return k && st.selected[k] && st.selected[k] === (btn.getAttribute('data-value') || '') && (btn.getAttribute('data-image') || '');
        });
        if (fallbackSelected) {
            swapCardImage(card, fallbackSelected.getAttribute('data-image') || '', fallbackSelected.getAttribute('data-srcset') || '', fallbackSelected.getAttribute('data-sizes') || '');
        } else {
            swapCardImage(card, '', '', '');
        }
        swapCardPrice(card, '');
        syncInlineCard(container);
    }

    // Hybrid & Inline card swatch clicks
    document.addEventListener('click', e => {
        // Inline expand +N
        const expandBtn = closestEl(e.target, '[data-oyiso-inline-expand]');
        if (expandBtn) {
            e.preventDefault();
            hideTooltip(true);
            const group = expandBtn.closest('.oyiso-swatches');
            if (!group) return;
            const expanded = expandBtn.getAttribute('aria-expanded') === 'true';
            const nextExpanded = !expanded;
            let hidSelected = false;
            group.querySelectorAll('[data-oyiso-collapsed]').forEach(el => {
                el.classList.toggle('is-collapsed', !nextExpanded);
                if (!nextExpanded && el.classList.contains('is-selected')) {
                    hidSelected = true;
                }
            });
            expandBtn.setAttribute('aria-expanded', nextExpanded ? 'true' : 'false');
            if (!expandBtn.dataset.oyisoCountLabel) {
                expandBtn.dataset.oyisoCountLabel = expandBtn.textContent.trim();
            }
            const nextTip = nextExpanded ? (i18n.less || 'Less') : (i18n.more || 'More');
            expandBtn.textContent = nextExpanded ? (i18n.less || 'Less') : expandBtn.dataset.oyisoCountLabel;
            expandBtn.setAttribute('aria-label', nextTip);
            if (expandBtn.hasAttribute('data-oyiso-tooltip')) {
                expandBtn.setAttribute('data-oyiso-tooltip', nextTip);
            }
            if (!nextExpanded) {
                if (hidSelected) {
                    const inlineContainer = group.closest('.oyiso-card-swatches--inline');
                    if (inlineContainer) clearInlineAttrSelection(inlineContainer, group);
                }
                const autoHost = expandBtn.closest('[data-oyiso-auto-rows]');
                if (autoHost) layoutAutoRowHost(autoHost, true);
            }
            return;
        }

        // Hybrid card swatch click: toggle preview image, preselect for modal, and switch CTA to Add to cart on single-attribute products
        const hybridSwatch = closestEl(e.target, '.oyiso-swatches--card .oyiso-swatch[data-value]');
        if (hybridSwatch) {
            e.preventDefault();
            handleSwatchClickTooltip(hybridSwatch);
            const container = hybridSwatch.closest('.oyiso-card-swatches');
            const group = hybridSwatch.closest('.oyiso-swatches');
            const card = findCardRoot(hybridSwatch);
            if (!container || !group) return;

            const productId = parseInt(container.getAttribute('data-oyiso-card-swatches') || '0', 10);
            const cta = findCardButton(card, productId);
            const isSingleAttr = container.getAttribute('data-oyiso-single-attr') === '1';
            const wasSelected = hybridSwatch.classList.contains('is-selected');
            if (wasSelected) {
                clearHybridCardSelection(container, group);
            } else {
                group.querySelectorAll('.oyiso-swatch[data-value]').forEach(btn => {
                    btn.classList.remove('is-selected');
                    btn.setAttribute('aria-checked', 'false');
                });
                hybridSwatch.classList.add('is-selected');
                hybridSwatch.setAttribute('aria-checked', 'true');
                container.dataset.oyisoPreselectAttr = group.getAttribute('data-oyiso-attr') || '';
                container.dataset.oyisoPreselectVal = hybridSwatch.getAttribute('data-value') || '';
                swapCardImage(
                    card,
                    hybridSwatch.getAttribute('data-image') || '',
                    hybridSwatch.getAttribute('data-srcset') || '',
                    hybridSwatch.getAttribute('data-sizes') || ''
                );
                const priceHtml = hybridSwatch.getAttribute('data-price-html') || '';
                swapCardPrice(card, priceHtml);

                const variationId = parseInt(hybridSwatch.getAttribute('data-variation-id') || '0', 10);
                const isOos = hybridSwatch.classList.contains('is-oos') || hybridSwatch.classList.contains('is-unavailable');
                if (isSingleAttr && variationId > 0 && !isOos) {
                    container.dataset.oyisoReadyVariationId = String(variationId);
                    if (cta) {
                        setCardButtonLabel(cta, i18n.addToCart || 'Add to cart');
                        cta.dataset.oyisoReady = '1';
                    }
                } else {
                    delete container.dataset.oyisoReadyVariationId;
                    if (cta) {
                        restoreCardButtonLabel(cta);
                        cta.dataset.oyisoReady = '0';
                    }
                }
            }
            return;
        }

        // Inline card swatch click
        const inlineSwatch = closestEl(e.target, '.oyiso-swatches--card-inline .oyiso-swatch[data-value]');
        if (inlineSwatch && !inlineSwatch.disabled) {
            e.preventDefault();
            handleSwatchClickTooltip(inlineSwatch);
            const container = inlineSwatch.closest('.oyiso-card-swatches--inline');
            const group = inlineSwatch.closest('.oyiso-swatches');
            const card = findCardRoot(inlineSwatch);
            if (!container || !group) return;

            const st = getInlineCardState(container);
            const attrKey = group.getAttribute('data-oyiso-attr') || '';
            const val = inlineSwatch.getAttribute('data-value') || '';
            const nextVal = st.selected[attrKey] === val ? '' : val;
            st.selected[attrKey] = nextVal;

            if (nextVal) {
                const img = inlineSwatch.getAttribute('data-image') || '';
                if (img) {
                    swapCardImage(card, img, inlineSwatch.getAttribute('data-srcset') || '', inlineSwatch.getAttribute('data-sizes') || '');
                }
            } else {
                const fallbackSelected = Array.from(container.querySelectorAll('.oyiso-swatch[data-value][data-image]')).find(btn => {
                    const g = btn.closest('.oyiso-swatches');
                    const k = g ? g.getAttribute('data-oyiso-attr') || '' : '';
                    return k && st.selected[k] && st.selected[k] === (btn.getAttribute('data-value') || '') && (btn.getAttribute('data-image') || '');
                });
                if (fallbackSelected) {
                    swapCardImage(card, fallbackSelected.getAttribute('data-image') || '', fallbackSelected.getAttribute('data-srcset') || '', fallbackSelected.getAttribute('data-sizes') || '');
                } else {
                    swapCardImage(card, '', '', '');
                }
                swapCardPrice(card, '');
            }

            syncInlineCard(container);
        }
    });

    function initInlineCards() {
        document.querySelectorAll('.oyiso-card-swatches--inline:not([data-oyiso-inline-init="1"])').forEach(container => {
            container.dataset.oyisoInlineInit = '1';
            syncInlineCard(container);
        });
    }

    // -------------------------------------------------------------------------
    // 5b. Auto-row responsive card swatch fitting (batched read/write, zero thrashing)
    // -------------------------------------------------------------------------
    const autoRowPending = new Set();
    let autoRowRaf = 0;
    let autoRowResizeObserver = null;
    const AUTO_FIT_EPS = 0.02;

    function computeAutoVisibleCount(widths, innerWidth, gap, maxRows, totalTerms, getMoreWidth) {
        const count = widths.length;
        if (count === 0) {
            return { visibleCount: 0, overflow: Math.max(0, totalTerms) };
        }

        // Prefix states[k] = { row, rowWidth } after placing k swatches (1..maxFit)
        const states = [{ row: 1, rowWidth: 0 }];
        let row = 1;
        let rowWidth = 0;
        let maxFit = 0;

        for (let i = 0; i < count; i++) {
            const w = Math.max(1, widths[i]);
            if (rowWidth === 0) {
                rowWidth = w;
            } else if (rowWidth + gap + w <= innerWidth + AUTO_FIT_EPS) {
                rowWidth += gap + w;
            } else {
                row += 1;
                rowWidth = w;
            }
            if (row > maxRows) {
                break;
            }
            maxFit = i + 1;
            states[maxFit] = { row, rowWidth };
        }

        // Every term fits within maxRows without needing a "+N" chip
        if (totalTerms <= count && maxFit === count) {
            return { visibleCount: count, overflow: 0 };
        }

        const upper = Math.min(maxFit, Math.max(0, totalTerms - 1));
        for (let k = upper; k >= 1; k--) {
            const overflow = totalTerms - k;
            const moreW = Math.max(1, getMoreWidth(overflow));
            const st = states[k];
            if (st.rowWidth + gap + moreW <= innerWidth + AUTO_FIT_EPS || st.row < maxRows) {
                return { visibleCount: k, overflow };
            }
        }

        // Fallback when container is ultra-narrow: keep at least 1 swatch visible when available
        const fallbackVisible = Math.min(1, count);
        return { visibleCount: fallbackVisible, overflow: Math.max(0, totalTerms - fallbackVisible) };
    }

    function measureExactWidth(el) {
        if (!el) return 0;
        const rectW = typeof el.getBoundingClientRect === 'function' ? el.getBoundingClientRect().width : 0;
        const raw = rectW || el.offsetWidth || 0;
        return raw > 0 ? Math.round(raw * 100) / 100 : 0;
    }

    function readAutoHostMetrics(host, group, force) {
        if (!force && host._oyisoLayoutMetrics) {
            return host._oyisoLayoutMetrics;
        }
        const hostStyle = window.getComputedStyle ? window.getComputedStyle(host) : null;
        const hostInset = hostStyle
            ? (parseFloat(hostStyle.paddingLeft) || 0)
                + (parseFloat(hostStyle.paddingRight) || 0)
                + (parseFloat(hostStyle.borderLeftWidth) || 0)
                + (parseFloat(hostStyle.borderRightWidth) || 0)
            : 0;
        const groupStyle = window.getComputedStyle ? window.getComputedStyle(group) : null;
        const padLeft = groupStyle ? (parseFloat(groupStyle.paddingLeft) || 0) : 4;
        const padRight = groupStyle ? (parseFloat(groupStyle.paddingRight) || 0) : 4;
        const rawGap = groupStyle ? (parseFloat(groupStyle.columnGap) || parseFloat(groupStyle.gap)) : NaN;
        const gap = Number.isFinite(rawGap) && rawGap >= 0 ? rawGap : 6;
        const metrics = { hostInset, padLeft, padRight, gap };
        host._oyisoLayoutMetrics = metrics;
        return metrics;
    }

    function isUniformSquareSwatches(swatches) {
        if (!swatches.length) return false;
        const first = swatches[0];
        const isAutoImg = first.classList.contains('oyiso-swatch--auto-image');
        const isColor = !isAutoImg && first.classList.contains('oyiso-swatch--color');
        if (!isAutoImg && !isColor) return false;
        const cls = isAutoImg ? 'oyiso-swatch--auto-image' : 'oyiso-swatch--color';
        for (let i = 1; i < swatches.length; i++) {
            if (!swatches[i].classList.contains(cls)) return false;
        }
        return true;
    }

    function layoutAutoRowHosts(hostList, force = false) {
        if (!hostList || !hostList.length) return;
        const seen = new Set();
        const work = [];

        // Phase 0 (Batch Read): filter candidates and read host widths in one pass
        for (let i = 0; i < hostList.length; i++) {
            const host = hostList[i];
            if (!host || !host.isConnected || seen.has(host)) continue;
            seen.add(host);

            const group = host.querySelector(':scope > .oyiso-swatches') || host.querySelector('.oyiso-swatches');
            if (!group) continue;

            const moreBtn = group.querySelector('[data-oyiso-auto-more]');
            const isInline = Boolean(moreBtn && moreBtn.hasAttribute('data-oyiso-inline-expand'));
            if (isInline && moreBtn.getAttribute('aria-expanded') === 'true') {
                continue;
            }

            const hostWidth = measureExactWidth(host);
            if (hostWidth <= 0) {
                continue;
            }
            if (!force && host.dataset.oyisoAutoReady === '1' && host._oyisoLastAutoW === hostWidth) {
                continue;
            }

            const swatches = Array.from(group.querySelectorAll('.oyiso-swatch[data-value]'));
            if (swatches.length === 0) {
                if (moreBtn) moreBtn.classList.add('is-auto-hidden');
                host.dataset.oyisoAutoReady = '1';
                host._oyisoLastAutoW = hostWidth;
                continue;
            }

            const maxRows = Math.max(1, Math.min(5, parseInt(host.getAttribute('data-oyiso-auto-rows') || '1', 10) || 1));
            const totalTerms = Math.max(
                swatches.length,
                parseInt(host.getAttribute('data-oyiso-total-terms') || String(swatches.length), 10) || swatches.length
            );
            const isUniform = isUniformSquareSwatches(swatches);
            const sampleBtn = isUniform
                ? (swatches.find(btn => !btn.classList.contains('is-oos') && !btn.classList.contains('is-unavailable')) || swatches[0])
                : null;
            const needsSwatchMeasure = force || (isUniform
                ? !(sampleBtn._oyisoNaturalW > 0)
                : swatches.some(btn => !(btn._oyisoNaturalW > 0)));
            const needsMoreMeasure = Boolean(moreBtn && (force || !moreBtn._oyisoDigitWidths));
            const maxDigits = Math.min(3, Math.max(2, String(totalTerms).length));

            work.push({
                host,
                group,
                moreBtn,
                isInline,
                maxRows,
                swatches,
                sampleBtn,
                totalTerms,
                hostWidth,
                isUniform,
                needsSwatchMeasure,
                needsMoreMeasure,
                maxDigits,
                metrics: null,
                widths: null,
                prevMoreText: '',
                moreCache: null,
            });
        }

        if (!work.length) return;

        // Phase 1 (Batch Write): reveal only elements that actually need measurement
        for (let i = 0; i < work.length; i++) {
            const item = work[i];
            if (item.needsSwatchMeasure) {
                if (item.isUniform) {
                    item.sampleBtn.classList.remove('is-auto-hidden', 'is-collapsed');
                } else {
                    for (let j = 0; j < item.swatches.length; j++) {
                        item.swatches[j].classList.remove('is-auto-hidden', 'is-collapsed');
                    }
                }
            }
            if (item.needsMoreMeasure) {
                item.prevMoreText = item.moreBtn.textContent;
                item.moreCache = Object.create(null);
                item.moreBtn.classList.remove('is-auto-hidden');
                item.moreBtn.textContent = '+8';
            }
        }

        // Phase 2 (Batch Read): single reflow measures styles, swatch widths, and 1-digit "+8" across all cards
        for (let i = 0; i < work.length; i++) {
            const item = work[i];
            item.metrics = readAutoHostMetrics(item.host, item.group, force);

            if (item.isUniform) {
                let w = item.sampleBtn._oyisoNaturalW;
                if (item.needsSwatchMeasure || !(w > 0)) {
                    const measured = measureExactWidth(item.sampleBtn);
                    w = measured > 0 ? measured : (w || 32);
                    for (let j = 0; j < item.swatches.length; j++) {
                        item.swatches[j]._oyisoNaturalW = w;
                    }
                }
                item.widths = new Array(item.swatches.length).fill(w);
            } else {
                item.widths = item.swatches.map(btn => {
                    if (!item.needsSwatchMeasure && btn._oyisoNaturalW > 0) {
                        return btn._oyisoNaturalW;
                    }
                    const w = measureExactWidth(btn);
                    if (w > 0) btn._oyisoNaturalW = w;
                    return w || btn._oyisoNaturalW || 32;
                });
            }

            if (item.needsMoreMeasure) {
                item.moreCache[1] = measureExactWidth(item.moreBtn) || 32;
            }
        }

        // Phase 3 (Batched Write + Read for multi-digit "+88" / "+888"): at most 1 reflow per extra digit across all cards
        for (let d = 2; d <= 3; d++) {
            const digitLabel = '+' + '8'.repeat(d);
            let anyForDigit = false;
            for (let i = 0; i < work.length; i++) {
                const item = work[i];
                if (item.needsMoreMeasure && item.maxDigits >= d) {
                    item.moreBtn.textContent = digitLabel;
                    anyForDigit = true;
                }
            }
            if (!anyForDigit) break;
            for (let i = 0; i < work.length; i++) {
                const item = work[i];
                if (item.needsMoreMeasure && item.maxDigits >= d) {
                    item.moreCache[d] = measureExactWidth(item.moreBtn) || (32 + (d - 1) * 6);
                }
            }
        }

        // Phase 4 (Compute + Batch Apply Writes): zero reflows
        for (let i = 0; i < work.length; i++) {
            const item = work[i];
            const { host, group, moreBtn, isInline, maxRows, swatches, totalTerms, hostWidth, metrics, widths } = item;

            if (item.needsMoreMeasure) {
                moreBtn.textContent = item.prevMoreText;
                moreBtn._oyisoDigitWidths = item.moreCache;
            }

            const innerWidth = Math.max(0, hostWidth - metrics.hostInset - metrics.padLeft - metrics.padRight);
            const getMoreWidth = overflow => {
                if (!moreBtn) return 0;
                const digits = String(Math.max(1, overflow)).length;
                const cache = moreBtn._oyisoDigitWidths;
                if (cache && cache[digits] > 0) return cache[digits];
                if (cache && cache[2] > 0) return cache[2] + Math.max(0, digits - 2) * 7;
                return 32 + Math.max(0, digits - 1) * 6;
            };

            const { visibleCount, overflow } = computeAutoVisibleCount(widths, innerWidth, metrics.gap, maxRows, totalTerms, getMoreWidth);

            let hidSelectedSwatch = false;
            for (let j = 0; j < swatches.length; j++) {
                const btn = swatches[j];
                const hide = j >= visibleCount;
                if (hide && btn.classList.contains('is-selected')) {
                    hidSelectedSwatch = true;
                }
                if (isInline) {
                    btn.classList.toggle('is-collapsed', hide);
                    btn.classList.remove('is-auto-hidden');
                    if (hide) {
                        if (!btn.hasAttribute('data-oyiso-collapsed')) btn.setAttribute('data-oyiso-collapsed', '1');
                    } else if (btn.hasAttribute('data-oyiso-collapsed')) {
                        btn.removeAttribute('data-oyiso-collapsed');
                    }
                } else {
                    btn.classList.toggle('is-auto-hidden', hide);
                }
            }

            if (hidSelectedSwatch) {
                if (isInline) {
                    const inlineContainer = host.closest('.oyiso-card-swatches--inline');
                    if (inlineContainer) clearInlineAttrSelection(inlineContainer, group);
                } else {
                    clearHybridCardSelection(host, group);
                }
            }

            if (moreBtn) {
                if (overflow > 0) {
                    const countLabel = `+${overflow}`;
                    if (moreBtn.textContent !== countLabel) {
                        moreBtn.textContent = countLabel;
                    }
                    if (isInline) {
                        moreBtn.dataset.oyisoCountLabel = countLabel;
                    }
                    moreBtn.classList.remove('is-auto-hidden');
                } else {
                    moreBtn.classList.add('is-auto-hidden');
                }
            }

            host.dataset.oyisoAutoReady = '1';
            host._oyisoLastAutoW = hostWidth;
        }
    }

    function layoutAutoRowHost(host, force = false) {
        if (!host) return;
        layoutAutoRowHosts([host], force);
    }

    function flushAutoRowLayouts() {
        autoRowRaf = 0;
        const hosts = Array.from(autoRowPending);
        autoRowPending.clear();
        layoutAutoRowHosts(hosts, false);
    }

    function scheduleAutoRowLayout(host) {
        if (!host) return;
        autoRowPending.add(host);
        if (!autoRowRaf) {
            if (typeof window.requestAnimationFrame === 'function') {
                let flushed = false;
                const id = window.requestAnimationFrame(() => {
                    flushed = true;
                    flushAutoRowLayouts();
                });
                autoRowRaf = flushed ? 0 : (id || 1);
            } else {
                flushAutoRowLayouts();
            }
        }
    }

    function ensureAutoRowObserver() {
        if (autoRowResizeObserver || typeof window.ResizeObserver !== 'function') {
            return autoRowResizeObserver;
        }
        // Run synchronously inside ResizeObserver (fires before paint) in one batched pass so resizing never flashes or thrashes
        autoRowResizeObserver = new window.ResizeObserver(entries => {
            const targets = [];
            for (let i = 0; i < entries.length; i++) {
                const target = entries[i] && entries[i].target;
                if (target) targets.push(target);
            }
            if (targets.length) {
                layoutAutoRowHosts(targets, false);
            }
        });
        return autoRowResizeObserver;
    }

    function initAutoRowCards(force = false, recheckAll = false) {
        const selector = (force || recheckAll)
            ? '[data-oyiso-auto-rows]'
            : '[data-oyiso-auto-rows]:not([data-oyiso-auto-ready="1"])';
        const hosts = document.querySelectorAll(selector);
        if (!hosts.length) return;
        const observer = ensureAutoRowObserver();
        const list = [];
        hosts.forEach(host => {
            if (observer && host.dataset.oyisoAutoObserved !== '1') {
                host.dataset.oyisoAutoObserved = '1';
                observer.observe(host);
            }
            list.push(host);
        });
        layoutAutoRowHosts(list, force);
    }

    if (typeof window.ResizeObserver !== 'function') {
        let autoRowResizeTimer = null;
        window.addEventListener('resize', () => {
            clearTimeout(autoRowResizeTimer);
            autoRowResizeTimer = setTimeout(() => initAutoRowCards(false, true), 60);
        }, { passive: true });
    }

    if (document.fonts && document.fonts.ready && typeof document.fonts.ready.then === 'function') {
        document.fonts.ready.then(() => {
            const hosts = [];
            document.querySelectorAll('[data-oyiso-auto-rows]').forEach(host => {
                if (host.querySelector('.oyiso-swatch--label, .oyiso-swatch--image-label')) {
                    hosts.push(host);
                }
            });
            if (hosts.length) {
                layoutAutoRowHosts(hosts, true);
            }
        }).catch(() => {});
    }

    if (typeof window.MutationObserver === 'function' && document.body && (settings.cardLimitMode || 'auto') === 'auto') {
        const IGNORED_MUTATION_IDS = new Set([
            'oyiso-swatch-tooltip',
            'oyiso-swatch-tooltip-sizer',
            'oyiso-swatch-modal',
            'oyiso-swatch-toast',
        ]);
        const autoRowMutationObserver = new window.MutationObserver(mutations => {
            let observer = null;
            for (let i = 0; i < mutations.length; i++) {
                const target = mutations[i].target;
                if (target && target.nodeType === 1) {
                    if (IGNORED_MUTATION_IDS.has(target.id)) continue;
                    if (target.closest && target.closest('#oyiso-swatch-modal, #oyiso-swatch-tooltip, #oyiso-swatch-toast')) continue;
                }
                const added = mutations[i].addedNodes;
                if (!added || !added.length) continue;
                for (let j = 0; j < added.length; j++) {
                    const node = added[j];
                    if (!node || node.nodeType !== 1 || IGNORED_MUTATION_IDS.has(node.id)) continue;
                    let targets = null;
                    if (node.hasAttribute && node.hasAttribute('data-oyiso-auto-rows')) {
                        targets = [node];
                    } else if (node.childElementCount > 0 && typeof node.querySelectorAll === 'function') {
                        const found = node.querySelectorAll('[data-oyiso-auto-rows]');
                        if (found.length) targets = found;
                    }
                    if (!targets) continue;
                    if (!observer) observer = ensureAutoRowObserver();
                    for (let k = 0; k < targets.length; k++) {
                        const host = targets[k];
                        if (observer && host.dataset.oyisoAutoObserved !== '1') {
                            host.dataset.oyisoAutoObserved = '1';
                            observer.observe(host);
                        }
                        scheduleAutoRowLayout(host);
                    }
                }
            }
        });
        autoRowMutationObserver.observe(document.body, { childList: true, subtree: true });
    }

    function initDynamicElements() {
        syncAutoThemes(false);
        initSingleProductForms();
        initInlineCards();
        initAutoRowCards(false);
    }

    if (typeof window.MutationObserver === 'function' && (settings.themeMode || 'auto') === 'auto') {
        const themeAttrFilter = ['class', 'data-theme', 'data-color-scheme', 'data-bs-theme', 'style'];
        const rootThemeObserver = new window.MutationObserver(() => {
            syncAutoThemes(true);
        });
        if (document.documentElement) {
            rootThemeObserver.observe(document.documentElement, { attributes: true, attributeFilter: themeAttrFilter });
        }
        if (document.body) {
            rootThemeObserver.observe(document.body, { attributes: true, attributeFilter: themeAttrFilter });
        }
    }

    // -------------------------------------------------------------------------
    // 6. AJAX Add to Cart + WC Classic & Block Cart Sync
    // -------------------------------------------------------------------------
    const OPEN_CART_DRAWER_SELECTOR = [
        '.cart-widget-side.wd-opened',
        '.wc-block-components-drawer__screen-overlay:not(.wc-block-components-drawer__screen-overlay--is-hidden)',
        '.elementor-menu-cart--shown',
        '.ct-drawer-canvas.active',
        '.ast-mobile-cart-active',
        '.xoo-wsc-cart-active',
        '.fkcart-modal-open',
    ].join(', ');

    function isThemeCartDrawerOpen() {
        return Boolean(document.querySelector(OPEN_CART_DRAWER_SELECTOR));
    }

    function openThemeCartDrawer() {
        // 1. Check if a known slide-out cart drawer is already visibly open (note: WC Blocks keeps its overlay in DOM with --is-hidden when closed)
        if (isThemeCartDrawerOpen()) {
            return true;
        }

        // 2. Try common theme & WooCommerce Block Mini-Cart drawer triggers (prefer visible trigger when desktop/mobile headers both render)
        const selectors = [
            '.wc-block-mini-cart__button',
            '.cart-widget-opener > a',
            '.woodmart-shopping-cart.cart-widget-opener > a',
            '.elementor-menu-cart__toggle_button',
            '.ast-cart-drawer-open',
            '.ast-site-header-cart .cart-container',
            '.ct-header-cart .ct-cart-item',
            '.ct-cart-item[data-id="cart"]',
            '.header-cart-link[data-open]',
            '.kadence-header-cart-button',
            '.header-cart-wrap .drawer-toggle',
            '.xoo-wsc-cart-trigger',
            '.fkcart-mini-toggler',
            '.xt_woofc-trigger',
        ];
        for (let i = 0; i < selectors.length; i++) {
            const candidates = Array.from(document.querySelectorAll(selectors[i]));
            if (!candidates.length) continue;
            const visible = candidates.find(el => el.offsetParent !== null);
            const btn = visible || candidates[0];
            if (btn && typeof btn.click === 'function') {
                btn.click();
                return true;
            }
        }
        return false;
    }

    async function ajaxAddToCart(productId, variationId, variationAttrs, quantity, triggerBtn, onBeforeNotify) {
        const formData = new FormData();
        formData.append('action', cfg.ajaxAction);
        formData.append('nonce', cfg.nonce);
        formData.append('product_id', String(productId));
        formData.append('variation_id', String(variationId));
        formData.append('quantity', String(quantity));
        Object.entries(variationAttrs || {}).forEach(([k, v]) => {
            if (v !== '') formData.append(`variation[${k}]`, String(v));
        });

        const res = await fetch(cfg.ajaxUrl, {
            method: 'POST',
            credentials: 'same-origin',
            headers: { 'X-Oyiso-Swatch-Request': '1' },
            body: formData,
        });
        let json = null;
        try {
            json = await res.json();
        } catch {
            json = null;
        }
        if (!res.ok || !json || !json.success) {
            throw new Error((json && json.data && json.data.message) || i18n.loadError || 'Add to cart failed.');
        }

        const data = json.data || {};
        const afterMode = settings.afterAddToCart || 'drawer';

        // Always update classic fragments in DOM quietly so mini-cart counts/items stay accurate
        if (data.fragments && typeof data.fragments === 'object') {
            Object.entries(data.fragments).forEach(([selector, html]) => {
                if (typeof html !== 'string') return;
                try {
                    document.querySelectorAll(selector).forEach(node => {
                        const tmp = document.createElement('div');
                        tmp.innerHTML = html;
                        if (tmp.firstElementChild) {
                            node.replaceWith(tmp.firstElementChild);
                        } else if (tmp.childNodes.length > 0) {
                            node.innerHTML = html;
                        }
                    });
                } catch {
                    // Ignore third-party non-CSS fragment keys (e.g. jQuery-only selectors)
                }
            });
            try {
                const fragParams = window.wc_cart_fragments_params || window.wd_cart_fragments_params;
                if (fragParams && fragParams.fragment_name && window.sessionStorage) {
                    window.sessionStorage.setItem(fragParams.fragment_name, JSON.stringify(data.fragments));
                    window.sessionStorage.setItem('wc_cart_created', String(Date.now()));
                    if (data.cart_hash && fragParams.cart_hash_key) {
                        window.sessionStorage.setItem(fragParams.cart_hash_key, data.cart_hash);
                        if (window.localStorage) window.localStorage.setItem(fragParams.cart_hash_key, data.cart_hash);
                    }
                }
            } catch {
                // Ignore storage quota/privacy mode errors
            }
        }

        // Sync WooCommerce Blocks Mini-Cart store if present
        try {
            if (window.wp && window.wp.data && typeof window.wp.data.dispatch === 'function') {
                const store = window.wp.data.dispatch('wc/store/cart');
                if (store && typeof store.invalidateResolutionForStore === 'function') {
                    store.invalidateResolutionForStore();
                }
            }
            document.body.dispatchEvent(new CustomEvent('wc-blocks_added_to_cart', { bubbles: true }));
        } catch {
            // Optional block cart store
        }

        // Allow caller (e.g. quick-select modal) to close and release scroll lock BEFORE opening theme cart drawers
        if (typeof onBeforeNotify === 'function') {
            try {
                onBeforeNotify(data);
            } catch {
                // Ignore caller cleanup errors
            }
        }

        if (afterMode === 'redirect' && (data.cart_url || cfg.cartUrl)) {
            window.location.href = data.cart_url || cfg.cartUrl;
            return data;
        }

        if (afterMode === 'drawer') {
            if (window.jQuery) {
                try {
                    // Pass an empty jQuery collection so WC core's updateButton doesn't add `.added`
                    // (which themes like Blocksy hide via display:none) or inject a stray View Cart link on the card.
                    window.jQuery(document.body).trigger('added_to_cart', [
                        data.fragments || {},
                        data.cart_hash || '',
                        window.jQuery(),
                    ]);
                } catch {
                    // Isolate third-party added_to_cart listener errors (e.g. WoodMart fragment timestamp checks)
                }
            }
            // Fallback for themes / WC Blocks Mini-Cart that don't listen to jQuery added_to_cart
            setTimeout(() => {
                if (!openThemeCartDrawer()) {
                    showToast(i18n.added || 'Added to cart', true);
                }
            }, 120);
        } else if (window.jQuery) {
            try {
                // Quietly refresh fragments without forcing theme side-cart drawers open
                window.jQuery(document.body).trigger('wc_fragments_refreshed');
            } catch {
                // Isolate third-party fragment refresh errors
            }
        }

        return data;
    }

    // -------------------------------------------------------------------------
    // 7. Quick-Select Modal / Mobile Bottom Sheet
    // -------------------------------------------------------------------------
    function getModalRoot() {
        let root = document.getElementById('oyiso-swatch-modal');
        if (!root) {
            root = document.createElement('div');
            root.id = 'oyiso-swatch-modal';
            root.className = 'oyiso-swatch-modal';
            root.setAttribute('aria-hidden', 'true');
            root.setAttribute('data-oos-behavior', settings.oosBehavior || 'cross');
            root.setAttribute('data-oyiso-theme', resolveTargetTheme(document.body || document.documentElement));
            root.setAttribute('data-oyiso-modal-view', currentModalView);
            root.innerHTML = '<div class="oyiso-swatch-modal__backdrop" data-oyiso-modal-close></div>'
                + '<div class="oyiso-swatch-modal__dialog" role="dialog" aria-modal="true" aria-labelledby="oyiso-swatch-modal-title" tabindex="-1"></div>';
            document.body.appendChild(root);
        }
        return root;
    }

    const CLOSE_ICON_SVG = '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M18 6 6 18"/><path d="m6 6 12 12"/></svg>';
    const MINUS_ICON_SVG = '<svg class="oyiso-swatch-qty__icon" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 12h14"/></svg>';
    const PLUS_ICON_SVG = '<svg class="oyiso-swatch-qty__icon" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 12h14"/><path d="M12 5v14"/></svg>';
    const CART_ICON_SVG = '<svg class="oyiso-swatch-btn-icon" width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="8" cy="21" r="1"/><circle cx="19" cy="21" r="1"/><path d="M2.05 2.05h2l2.66 12.42a2 2 0 0 0 2 1.58h9.78a2 2 0 0 0 1.95-1.57l1.65-7.43H5.12"/></svg>';
    const SPINNER_ICON_SVG = '<svg class="oyiso-swatch-btn-icon oyiso-swatch-spinner" width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M21 12a9 9 0 1 1-6.219-8.56"/></svg>';
    const LINK_ARROW_ICON_SVG = '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M7 17 17 7"/><path d="M7 7h10v10"/></svg>';
    const CHECK_ICON_SVG = '<svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M20 6 9 17l-5-5"/></svg>';
    const VIEW_SMALL_ICON_SVG = '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3" y="3" width="4" height="4" rx="1"/><rect x="10" y="3" width="4" height="4" rx="1"/><rect x="17" y="3" width="4" height="4" rx="1"/><rect x="3" y="10" width="4" height="4" rx="1"/><rect x="10" y="10" width="4" height="4" rx="1"/><rect x="17" y="10" width="4" height="4" rx="1"/><rect x="3" y="17" width="4" height="4" rx="1"/><rect x="10" y="17" width="4" height="4" rx="1"/><rect x="17" y="17" width="4" height="4" rx="1"/></svg>';
    const VIEW_LARGE_ICON_SVG = '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3" y="3" width="7" height="7" rx="1.5"/><rect x="14" y="3" width="7" height="7" rx="1.5"/><rect x="3" y="14" width="7" height="7" rx="1.5"/><rect x="14" y="14" width="7" height="7" rx="1.5"/></svg>';
    const VIEW_LIST_ICON_SVG = '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><line x1="8" y1="6" x2="21" y2="6"/><line x1="8" y1="12" x2="21" y2="12"/><line x1="8" y1="18" x2="21" y2="18"/><line x1="3" y1="6" x2="3.01" y2="6"/><line x1="3" y1="12" x2="3.01" y2="12"/><line x1="3" y1="18" x2="3.01" y2="18"/></svg>';

    function isVisualModalAttr(attr) {
        if (!attr) return false;
        const style = attr.style || 'auto_image';
        const terms = Array.isArray(attr.terms) ? attr.terms : [];
        if (style === 'auto_image' || style === 'image_label') {
            return terms.some(t => Boolean(t && (t.image || t.catalog_image)));
        }
        if (style === 'color') {
            return terms.some(t => Boolean(t && t.color));
        }
        return false;
    }

    const MODAL_VIEW_ORDER = ['small', 'large', 'list'];

    function getModalViewIndex(view) {
        const idx = MODAL_VIEW_ORDER.indexOf(view);
        return idx >= 0 ? idx : 0;
    }

    function renderModalViewSwitcher(activeView) {
        const tipOn = Boolean(settings.showTooltip);
        const items = [
            { id: 'small', label: i18n.viewSmall || 'Small grid', icon: VIEW_SMALL_ICON_SVG },
            { id: 'large', label: i18n.viewLarge || 'Large grid', icon: VIEW_LARGE_ICON_SVG },
            { id: 'list', label: i18n.viewList || 'List', icon: VIEW_LIST_ICON_SVG },
        ];
        const activeIdx = getModalViewIndex(activeView);
        const btns = items.map(item => {
            const active = activeView === item.id;
            const tipAttr = tipOn ? ` data-oyiso-tooltip="${escHtml(item.label)}"` : '';
            return `<button type="button" class="oyiso-swatch-view-switch__btn${active ? ' is-active' : ''}" data-oyiso-modal-view="${item.id}" aria-pressed="${active ? 'true' : 'false'}" aria-label="${escHtml(item.label)}"${tipAttr}>${item.icon}</button>`;
        }).join('');
        return `<div class="oyiso-swatch-view-switch" role="group" aria-label="${escHtml(i18n.viewMode || 'View mode')}" style="--oyiso-view-idx:${activeIdx};"><span class="oyiso-swatch-view-switch__thumb" aria-hidden="true"></span>${btns}</div>`;
    }

    function renderModalSwatchButton(term, style, isSelected, isUnavailable, attrKey, viewMode = 'small') {
        let resolved = style || 'auto_image';
        const imgSrc = term.image || '';
        const largeImgSrc = term.catalog_image || imgSrc;
        if ((resolved === 'auto_image' || resolved === 'image_label') && !imgSrc && !largeImgSrc) resolved = 'label';
        if (resolved === 'color' && !term.color) resolved = 'label';

        const colorBg = term.color_secondary
            ? `linear-gradient(135deg, ${term.color} 50%, ${term.color_secondary} 50%)`
            : (term.color || '');

        if (viewMode === 'large' && (resolved === 'auto_image' || resolved === 'image_label' || resolved === 'color')) {
            const classes = ['oyiso-swatch', 'oyiso-swatch--card-lg'];
            if (isSelected) classes.push('is-selected');
            if (isUnavailable) classes.push('is-unavailable');

            const mediaHtml = resolved === 'color'
                ? `<span class="oyiso-swatch__card-media oyiso-swatch__card-media--color"><span class="oyiso-swatch__color" style="background:${escHtml(colorBg)};"></span><span class="oyiso-swatch__check" aria-hidden="true">${CHECK_ICON_SVG}</span></span>`
                : `<span class="oyiso-swatch__card-media"><img src="${escHtml(largeImgSrc)}" alt="${escHtml(term.label)}" loading="lazy" decoding="async" /><span class="oyiso-swatch__check" aria-hidden="true">${CHECK_ICON_SVG}</span></span>`;

            return `<button type="button" class="${classes.join(' ')}" role="radio" aria-checked="${isSelected ? 'true' : 'false'}" aria-label="${escHtml(term.label)}" data-oyiso-modal-swatch="${escHtml(attrKey)}" data-value="${escHtml(term.slug)}" data-label="${escHtml(term.label)}"${isUnavailable ? ' disabled' : ''}>${mediaHtml}<span class="oyiso-swatch__card-name" title="${escHtml(term.label)}">${escHtml(term.label)}</span></button>`;
        }

        if (viewMode === 'list') {
            const classes = ['oyiso-swatch', 'oyiso-swatch--row'];
            if (isSelected) classes.push('is-selected');
            if (isUnavailable) classes.push('is-unavailable');

            let thumbHtml = '';
            if ((resolved === 'auto_image' || resolved === 'image_label') && (imgSrc || largeImgSrc)) {
                thumbHtml = `<span class="oyiso-swatch__row-thumb"><img src="${escHtml(imgSrc || largeImgSrc)}" alt="" loading="lazy" decoding="async" /></span>`;
            } else if (resolved === 'color') {
                thumbHtml = `<span class="oyiso-swatch__row-thumb oyiso-swatch__row-thumb--color"><span class="oyiso-swatch__color" style="background:${escHtml(colorBg)};"></span></span>`;
            } else {
                classes.push('oyiso-swatch--row-plain');
            }

            const inner = `${thumbHtml}<span class="oyiso-swatch__row-body"><span class="oyiso-swatch__text">${escHtml(term.label)}</span></span><span class="oyiso-swatch__row-end"><span class="oyiso-swatch__row-oos" aria-hidden="true">${escHtml(i18n.outOfStock || 'Out of stock')}</span><span class="oyiso-swatch__radio" aria-hidden="true">${CHECK_ICON_SVG}</span></span>`;
            return `<button type="button" class="${classes.join(' ')}" role="radio" aria-checked="${isSelected ? 'true' : 'false'}" aria-label="${escHtml(term.label)}" data-oyiso-modal-swatch="${escHtml(attrKey)}" data-value="${escHtml(term.slug)}" data-label="${escHtml(term.label)}"${isUnavailable ? ' disabled' : ''}>${inner}</button>`;
        }

        const classes = ['oyiso-swatch', `oyiso-swatch--${resolved.replace('_', '-')}`];
        if (isSelected) classes.push('is-selected');
        if (isUnavailable) classes.push('is-unavailable');

        const needsTip = settings.showTooltip && (resolved === 'auto_image' || resolved === 'color');
        const tipText = isUnavailable ? `${term.label} (${i18n.outOfStock || 'Out of stock'})` : term.label;
        const tipAttr = needsTip ? ` data-oyiso-tooltip="${escHtml(tipText)}"` : '';

        let inner = '';
        if (resolved === 'auto_image') {
            inner = `<span class="oyiso-swatch__media"><img src="${escHtml(imgSrc || largeImgSrc)}" alt="${escHtml(term.label)}" decoding="async" /></span>`;
        } else if (resolved === 'image_label') {
            inner = `<span class="oyiso-swatch__thumb"><img src="${escHtml(imgSrc || largeImgSrc)}" alt="" decoding="async" /></span><span class="oyiso-swatch__text">${escHtml(term.label)}</span>`;
        } else if (resolved === 'color') {
            inner = `<span class="oyiso-swatch__color" style="background:${escHtml(colorBg)};"></span>`;
        } else {
            inner = `<span class="oyiso-swatch__text">${escHtml(term.label)}</span>`;
        }

        return `<button type="button" class="${classes.join(' ')}" role="radio" aria-checked="${isSelected ? 'true' : 'false'}" aria-label="${escHtml(term.label)}" data-oyiso-modal-swatch="${escHtml(attrKey)}" data-value="${escHtml(term.slug)}" data-label="${escHtml(term.label)}"${tipAttr}${isUnavailable ? ' disabled' : ''}>${inner}</button>`;
    }

    function renderModalGroupHeadHtml(attr, switcherHtml) {
        return `<div class="oyiso-swatch-modal__group-head" data-oyiso-modal-head="${escHtml(attr.key)}">
            <div class="oyiso-swatch-modal__group-title">
                <span class="oyiso-swatch-modal__group-label">${escHtml(formatAttrLabel(attr.label))}</span>
                <span class="oyiso-swatch-modal__group-val" data-oyiso-modal-group-val="${escHtml(attr.key)}"></span>
            </div>
            ${switcherHtml}
        </div>`;
    }

    function renderModalGroupsHtml(p, viewMode, pinSingleHead = false) {
        const attrs = Array.isArray(p && p.attributes) ? p.attributes : [];
        const firstVisualIdx = attrs.findIndex(isVisualModalAttr);
        const showSwitcher = firstVisualIdx !== -1;
        const effectiveView = showSwitcher && VALID_MODAL_VIEWS.has(viewMode) ? viewMode : 'small';

        return attrs.map((attr, idx) => {
            const visualAttr = isVisualModalAttr(attr);
            const groupView = effectiveView === 'large'
                ? (visualAttr ? 'large' : 'small')
                : effectiveView;
            const radiusStyle = typeof attr.radius === 'number' ? ` style="--oyiso-swatch-radius:${attr.radius}px;"` : '';
            const buttons = (attr.terms || []).map(term => renderModalSwatchButton(term, attr.style, false, false, attr.key, groupView)).join('');
            const switcherHtml = showSwitcher && idx === firstVisualIdx ? renderModalViewSwitcher(effectiveView) : '';
            const headHtml = (pinSingleHead && attrs.length === 1) ? '' : renderModalGroupHeadHtml(attr, switcherHtml);
            return `<div class="oyiso-swatch-modal__group" data-oyiso-modal-group="${escHtml(attr.key)}">
                ${headHtml}
                <div class="oyiso-swatches oyiso-swatches--modal oyiso-swatches--view-${groupView}" role="radiogroup" aria-label="${escHtml(attr.label)}" data-oos-behavior="${escHtml(settings.oosBehavior || 'cross')}"${radiusStyle}>${buttons}</div>
            </div>`;
        }).join('');
    }

    let modalScrollbar = null;
    let nativeBodyObserver = null;
    let modalScrollFadeSync = null;
    let modalScrollFadeCleanup = null;
    let modalBodyHeightTimer = null;
    let osPluginsRegistered = false;

    function resetBodyHeightAnim(dialog) {
        clearTimeout(modalBodyHeightTimer);
        modalBodyHeightTimer = null;
        const wrapEl = dialog && dialog.querySelector('.oyiso-swatch-modal__body-wrap');
        const bodyEl = dialog && dialog.querySelector('.oyiso-swatch-modal__body');
        if (wrapEl) {
            wrapEl.style.height = '';
            wrapEl.style.transition = '';
            wrapEl.style.flex = '';
        }
        if (bodyEl) {
            bodyEl.classList.remove('is-height-animating');
            bodyEl.style.height = '';
            bodyEl.style.transition = '';
            bodyEl.style.flex = '';
        }
    }

    function destroyModalScrollbar() {
        if (modalScrollFadeCleanup) {
            modalScrollFadeCleanup();
            modalScrollFadeCleanup = null;
        }
        modalScrollFadeSync = null;
        if (nativeBodyObserver) {
            nativeBodyObserver.disconnect();
            nativeBodyObserver = null;
        }
        if (modalScrollbar) {
            try {
                modalScrollbar.destroy();
            } catch {
                // Ignore if already detached
            }
            modalScrollbar = null;
        }
    }

    function bindModalScrollFade(viewport, innerEl, fadeHost, osInstance, onResizeExtra) {
        if (!viewport) return;
        const target = fadeHost || viewport;
        if (fadeHost) {
            fadeHost.classList.toggle('has-os-scrollbar', Boolean(osInstance));
        }

        const syncFade = () => {
            if (!viewport.isConnected) return;
            const scrollTop = viewport.scrollTop || 0;
            const maxScroll = Math.max(0, (viewport.scrollHeight || 0) - (viewport.clientHeight || 0));
            const showTop = scrollTop > 1;
            const showBottom = (viewport.clientHeight || 0) > 0 && (maxScroll - scrollTop) > 1;
            if (showTop) target.setAttribute('data-fade-top', 'true');
            else target.removeAttribute('data-fade-top');
            if (showBottom) target.setAttribute('data-fade-bottom', 'true');
            else target.removeAttribute('data-fade-bottom');
        };

        const handleResize = () => {
            if (typeof onResizeExtra === 'function') onResizeExtra();
            syncFade();
        };

        modalScrollFadeSync = syncFade;
        handleResize();
        viewport.addEventListener('scroll', syncFade, { passive: true });
        window.addEventListener('resize', syncFade, { passive: true });

        let ro = null;
        if (typeof ResizeObserver === 'function') {
            ro = new ResizeObserver(handleResize);
            ro.observe(viewport);
            if (innerEl) ro.observe(innerEl);
        }

        let offOs = null;
        if (osInstance && typeof osInstance.on === 'function') {
            try {
                offOs = osInstance.on({ initialized: syncFade, updated: syncFade, scroll: syncFade });
            } catch {
                offOs = null;
            }
        }

        modalScrollFadeCleanup = () => {
            viewport.removeEventListener('scroll', syncFade);
            window.removeEventListener('resize', syncFade);
            if (ro) ro.disconnect();
            if (typeof offOs === 'function') {
                try { offOs(); } catch { /* ignore */ }
            }
            target.removeAttribute('data-fade-top');
            target.removeAttribute('data-fade-bottom');
            if (fadeHost) fadeHost.classList.remove('has-os-scrollbar');
        };
    }

    function mountModalScrollbar(dialog) {
        destroyModalScrollbar();
        const bodyEl = dialog && dialog.querySelector('.oyiso-swatch-modal__body');
        if (!bodyEl) {
            return;
        }
        const wrapEl = dialog.querySelector('.oyiso-swatch-modal__body-wrap') || bodyEl;
        const inner = bodyEl.querySelector('.oyiso-swatch-modal__body-inner');
        const globalOs = window.OverlayScrollbarsGlobal;
        const prefersNativeScroll = typeof window.matchMedia === 'function'
            && window.matchMedia('(max-width: 782px), (pointer: coarse)').matches;
        if (prefersNativeScroll || !globalOs || typeof globalOs.OverlayScrollbars !== 'function' || typeof ResizeObserver !== 'function') {
            bodyEl.removeAttribute('data-overlayscrollbars-initialize');
            const updateNativeOverflow = inner
                ? () => bodyEl.classList.toggle('has-no-overflow', inner.offsetHeight <= bodyEl.clientHeight)
                : null;
            bindModalScrollFade(bodyEl, inner, wrapEl, null, updateNativeOverflow);
            return;
        }
        if (!osPluginsRegistered && globalOs.ClickScrollPlugin) {
            osPluginsRegistered = true;
            try {
                globalOs.OverlayScrollbars.plugin(globalOs.ClickScrollPlugin);
            } catch {
                // Plugin already registered
            }
        }
        bodyEl.setAttribute('data-overlayscrollbars-initialize', '');
        modalScrollbar = globalOs.OverlayScrollbars(bodyEl, {
            overflow: {
                x: 'hidden',
                y: 'scroll',
            },
            scrollbars: {
                theme: 'os-theme-oyiso-swatch',
                visibility: 'auto',
                autoHide: 'leave',
                autoHideDelay: 500,
                dragScroll: true,
                clickScroll: true,
            },
        });
        const osViewport = modalScrollbar && typeof modalScrollbar.elements === 'function'
            ? modalScrollbar.elements().viewport
            : bodyEl.querySelector('[data-overlayscrollbars-viewport]');
        bindModalScrollFade(osViewport || bodyEl, inner, wrapEl, modalScrollbar, null);
    }

    function mountModalProduct(dialog, p) {
        destroyModalScrollbar();
        const attrs = Array.isArray(p && p.attributes) ? p.attributes : [];
        const pinSingleHead = attrs.length === 1;
        let pinnedHeadHtml = '';
        if (pinSingleHead) {
            const attr = attrs[0];
            const showSwitcher = isVisualModalAttr(attr);
            const effectiveView = showSwitcher && VALID_MODAL_VIEWS.has(currentModalView) ? currentModalView : 'small';
            const switcherHtml = showSwitcher ? renderModalViewSwitcher(effectiveView) : '';
            pinnedHeadHtml = `<div class="oyiso-swatch-modal__pinned-head">${renderModalGroupHeadHtml(attr, switcherHtml)}</div>`;
        }
        const groupsHtml = renderModalGroupsHtml(p, currentModalView, pinSingleHead);
        const bodyModClass = pinSingleHead
            ? ' has-pinned-head'
            : (attrs.length > 1 ? ' has-sticky-heads' : '');
        const root = document.getElementById('oyiso-swatch-modal');
        if (root) {
            root.setAttribute('data-oyiso-modal-view', currentModalView);
        }

        const initImg = p.image || p.thumb || '';
        const hasPermalink = Boolean(p.permalink);
        const viewLabel = i18n.viewProduct || 'View details';
        const thumbHtml = initImg
            ? (hasPermalink
                ? `<a class="oyiso-swatch-modal__thumb" href="${escHtml(p.permalink)}" aria-label="${escHtml(p.title)}"><img src="${escHtml(initImg)}" alt="${escHtml(p.title)}" data-oyiso-modal-img /></a>`
                : `<div class="oyiso-swatch-modal__thumb"><img src="${escHtml(initImg)}" alt="${escHtml(p.title)}" data-oyiso-modal-img /></div>`)
            : '';
        const titleHtml = hasPermalink
            ? `<a href="${escHtml(p.permalink)}" title="${escHtml(viewLabel)}">${escHtml(p.title)}<span class="oyiso-swatch-modal__title-arrow" aria-hidden="true">${LINK_ARROW_ICON_SVG}</span></a>`
            : escHtml(p.title);
        dialog.dataset.oyisoMountedProduct = String(p.product_id);
        dialog.dataset.oyisoMountedView = currentModalView;
        dialog.innerHTML = `<span class="oyiso-swatch-modal__handle" aria-hidden="true"></span>
            <div class="oyiso-swatch-modal__header">
                ${thumbHtml}
                <div class="oyiso-swatch-modal__meta">
                    <h3 id="oyiso-swatch-modal-title" class="oyiso-swatch-modal__title">${titleHtml}</h3>
                    <div class="oyiso-swatch-modal__price-row">
                        <span class="oyiso-swatch-modal__price" data-oyiso-modal-price>${p.price_html || ''}</span>
                        <span class="oyiso-swatch-modal__stock" data-oyiso-modal-stock></span>
                    </div>
                    <span class="oyiso-swatch-modal__sku" data-oyiso-modal-sku></span>
                </div>
                <button type="button" class="oyiso-swatch-modal__close" data-oyiso-modal-close aria-label="${escHtml(i18n.close || 'Close')}">${CLOSE_ICON_SVG}</button>
            </div>
            ${pinnedHeadHtml}
            <div class="oyiso-swatch-modal__body-wrap${attrs.length > 1 ? ' has-sticky-heads' : ''}">
                <div class="oyiso-swatch-modal__body${bodyModClass}">
                    <div class="oyiso-swatch-modal__body-inner">
                        <div class="oyiso-swatch-modal__error" data-oyiso-modal-error></div>
                        <div class="oyiso-swatch-modal__groups" data-oyiso-modal-groups>${groupsHtml}</div>
                    </div>
                </div>
            </div>
            <div class="oyiso-swatch-modal__footer">
                <div class="oyiso-swatch-qty" aria-label="${escHtml(i18n.quantity || 'Quantity')}">
                    <button type="button" class="oyiso-swatch-qty__btn" data-oyiso-modal-qty="-1" aria-label="${escHtml(i18n.decrease || 'Decrease quantity')}">${MINUS_ICON_SVG}</button>
                    <input type="text" inputmode="numeric" pattern="[0-9]*" class="oyiso-swatch-qty__val" data-oyiso-modal-qty-val value="1" aria-label="${escHtml(i18n.quantity || 'Quantity')}" />
                    <button type="button" class="oyiso-swatch-qty__btn" data-oyiso-modal-qty="1" aria-label="${escHtml(i18n.increase || 'Increase quantity')}">${PLUS_ICON_SVG}</button>
                </div>
                <button type="button" class="oyiso-swatch-modal__submit" data-oyiso-modal-submit></button>
            </div>`;
        mountModalScrollbar(dialog);
    }

    function setModalView(nextView, dialog) {
        if (!VALID_MODAL_VIEWS.has(nextView) || !modalState.product) return;
        const prevView = currentModalView;
        const dirPx = getModalViewIndex(nextView) >= getModalViewIndex(prevView) ? 6 : -6;
        currentModalView = nextView;
        writeStoredModalView(nextView);
        hideTooltip(true);

        const root = document.getElementById('oyiso-swatch-modal');
        if (root) {
            root.setAttribute('data-oyiso-modal-view', nextView);
        }
        const dlg = dialog || (root && root.querySelector('.oyiso-swatch-modal__dialog'));
        if (!dlg) return;

        const wrapEl = dlg.querySelector('.oyiso-swatch-modal__body-wrap');
        const bodyEl = dlg.querySelector('.oyiso-swatch-modal__body');
        const heightTarget = wrapEl || bodyEl;
        const groupsHost = dlg.querySelector('[data-oyiso-modal-groups]');
        if (!groupsHost) {
            mountModalProduct(dlg, modalState.product);
            syncModalInPlace(dlg, { skipAnimate: true });
            return;
        }

        const shouldAnimate = root && root.classList.contains('is-open') && dlg.isConnected
            && !window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

        // Capture current body wrapper height BEFORE swapping swatches so modal expands/contracts smoothly
        const prevBodyH = heightTarget ? heightTarget.getBoundingClientRect().height : 0;
        clearTimeout(modalSizeTimer);
        modalSizeTimer = null;
        resetDialogSizeStyles(dlg);
        resetBodyHeightAnim(dlg);

        // Update the existing segmented switcher in place so its sliding pill thumb glides smoothly
        const switcher = dlg.querySelector('.oyiso-swatch-view-switch');
        if (switcher) {
            switcher.style.setProperty('--oyiso-view-idx', String(getModalViewIndex(nextView)));
            switcher.querySelectorAll('button[data-oyiso-modal-view]').forEach(btn => {
                const isAct = btn.getAttribute('data-oyiso-modal-view') === nextView;
                btn.classList.toggle('is-active', isAct);
                btn.setAttribute('aria-pressed', isAct ? 'true' : 'false');
            });
        }

        // Swap only the swatch buttons inside each attribute group (preserving headings & switcher DOM)
        const attrs = Array.isArray(modalState.product.attributes) ? modalState.product.attributes : [];
        const hasVisual = attrs.some(isVisualModalAttr);
        const effectiveView = hasVisual ? nextView : 'small';

        attrs.forEach(attr => {
            const groupEl = groupsHost.querySelector(`[data-oyiso-modal-group="${escapeSelector(attr.key)}"]`);
            const listEl = groupEl && groupEl.querySelector('.oyiso-swatches--modal');
            if (!listEl) return;
            const visualAttr = isVisualModalAttr(attr);
            const groupView = effectiveView === 'large'
                ? (visualAttr ? 'large' : 'small')
                : effectiveView;
            listEl.className = `oyiso-swatches oyiso-swatches--modal oyiso-swatches--view-${groupView}`;
            listEl.innerHTML = (attr.terms || []).map(term => renderModalSwatchButton(term, attr.style, false, false, attr.key, groupView)).join('');
            if (shouldAnimate) {
                listEl.style.setProperty('--oyiso-view-enter-x', `${dirPx}px`);
                listEl.classList.remove('is-view-entering');
                void listEl.offsetWidth;
                listEl.classList.add('is-view-entering');
            }
        });

        dlg.dataset.oyisoMountedView = nextView;
        syncModalInPlace(dlg, { skipAnimate: true });

        // Reset viewport scroll to top when changing layouts so top fade clears cleanly
        const scrollVp = modalScrollbar && typeof modalScrollbar.elements === 'function'
            ? modalScrollbar.elements().viewport
            : bodyEl;
        if (scrollVp) {
            scrollVp.scrollTop = 0;
        }

        if (heightTarget && shouldAnimate && prevBodyH > 0) {
            heightTarget.style.transition = 'none';
            heightTarget.style.height = 'auto';
            heightTarget.style.flex = '0 1 auto';
            const nextBodyH = heightTarget.getBoundingClientRect().height;
            if (nextBodyH > 0 && Math.abs(nextBodyH - prevBodyH) >= 1) {
                if (bodyEl) bodyEl.classList.add('is-height-animating');
                heightTarget.style.height = `${prevBodyH.toFixed(2)}px`;
                void heightTarget.offsetHeight;
                heightTarget.style.transition = 'height 260ms cubic-bezier(0.22, 1, 0.36, 1)';
                heightTarget.style.height = `${nextBodyH.toFixed(2)}px`;
                modalBodyHeightTimer = setTimeout(() => {
                    modalBodyHeightTimer = null;
                    resetBodyHeightAnim(dlg);
                    if (modalScrollbar) {
                        try { modalScrollbar.update(); } catch { /* ignore */ }
                    }
                    if (modalScrollFadeSync) modalScrollFadeSync();
                }, 280);
            } else {
                resetBodyHeightAnim(dlg);
            }
        }

        if (modalScrollbar) {
            try { modalScrollbar.update(); } catch { /* ignore */ }
        }
        if (modalScrollFadeSync) {
            modalScrollFadeSync();
        }
    }

    let modalSizeTimer = null;

    function resetDialogSizeStyles(dialog) {
        if (!dialog) return;
        const header = dialog.querySelector('.oyiso-swatch-modal__header');
        if (header) {
            header.style.height = '';
            header.style.overflow = '';
        }
        dialog.querySelectorAll('.oyiso-swatch-modal__group-head').forEach(head => {
            head.style.height = '';
            head.style.overflow = '';
        });
    }

    function animateDialogSizeChange(dialog, mutateFn) {
        const root = document.getElementById('oyiso-swatch-modal');
        const shouldAnimate = root && root.classList.contains('is-open') && dialog.isConnected
            && !window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
        if (!shouldAnimate) {
            clearTimeout(modalSizeTimer);
            modalSizeTimer = null;
            resetDialogSizeStyles(dialog);
            mutateFn();
            return;
        }

        // Only animate the leaf rows (header & attribute headings) whose height actually changes;
        // keeping dialog itself at height: auto eliminates dual-transition desync, scrollbar flash, and footer jitter.
        const header = dialog.querySelector('.oyiso-swatch-modal__header');
        const heads = Array.from(dialog.querySelectorAll('.oyiso-swatch-modal__group-head'));
        const targets = header ? [header, ...heads] : heads;
        // CSS heights stay in layout pixels even during the dialog's opening transform.
        const measureHeights = () => targets.map(el => parseFloat(getComputedStyle(el).height));
        const prevHeights = measureHeights();

        clearTimeout(modalSizeTimer);
        modalSizeTimer = null;

        mutateFn();

        const prevTrans = targets.map(el => el.style.transition);
        targets.forEach(el => {
            el.style.transition = 'none';
            el.style.height = '';
            el.style.overflow = '';
        });

        const nextHeights = measureHeights();
        const changed = targets.map((_, i) => prevHeights[i] > 0 && Math.abs(nextHeights[i] - prevHeights[i]) >= 0.5);

        if (!changed.some(Boolean)) {
            targets.forEach((el, i) => { el.style.transition = prevTrans[i]; });
            return;
        }

        targets.forEach((el, i) => {
            if (changed[i]) {
                el.style.height = `${prevHeights[i].toFixed(2)}px`;
                el.style.overflow = 'hidden';
            }
        });

        void dialog.offsetHeight;

        targets.forEach((el, i) => {
            el.style.transition = prevTrans[i];
            if (changed[i]) {
                el.style.height = `${nextHeights[i].toFixed(2)}px`;
            }
        });

        modalSizeTimer = setTimeout(() => {
            modalSizeTimer = null;
            resetDialogSizeStyles(dialog);
            if (modalScrollbar) {
                try { modalScrollbar.update(); } catch { /* ignore */ }
            }
        }, 280);
    }

    function syncModalInPlace(dialog, options) {
        const p = modalState.product;
        if (!p) return;

        const runSync = () => {
            const matched = findExactVariation(p.variations || [], p.attributes || [], modalState.selected);

            // Pick best preview image: matched variation -> selected primary term -> product default
            let previewImg = matched && matched.image ? matched.image : '';
            if (!previewImg && p.attributes && p.attributes.length) {
                for (let i = 0; i < p.attributes.length; i++) {
                    const attr = p.attributes[i];
                    const chosenSlug = modalState.selected[attr.key];
                    if (!chosenSlug) continue;
                    const term = (attr.terms || []).find(t => t.slug === chosenSlug);
                    if (term && (term.catalog_image || term.image)) {
                        previewImg = term.catalog_image || term.image;
                        break;
                    }
                }
            }
            if (!previewImg) previewImg = p.image || p.thumb || '';

            const imgEl = dialog.querySelector('[data-oyiso-modal-img]');
            if (imgEl && previewImg && imgEl.getAttribute('src') !== previewImg) {
                imgEl.classList.add('is-swapping');
                imgEl.setAttribute('src', previewImg);
                requestAnimationFrame(() => imgEl.classList.remove('is-swapping'));
            }

            const priceEl = dialog.querySelector('[data-oyiso-modal-price]');
            if (priceEl) {
                const nextPrice = (matched && matched.price_html) ? matched.price_html : (p.price_html || '');
                if (priceEl.innerHTML !== nextPrice) priceEl.innerHTML = nextPrice;
            }

            const ready = Boolean(matched && isVariationReady(matched));
            const isMatchedOos = Boolean(matched && !ready);
            const stockEl = dialog.querySelector('[data-oyiso-modal-stock]');
            if (stockEl) {
                stockEl.textContent = matched
                    ? (matched.availability_html || (ready ? (i18n.inStock || 'In stock') : (i18n.outOfStock || 'Out of stock')))
                    : '';
                stockEl.classList.toggle('is-oos', isMatchedOos);
            }

            const skuEl = dialog.querySelector('[data-oyiso-modal-sku]');
            if (skuEl) {
                const sku = (matched && matched.sku) ? matched.sku : (p.sku || '');
                const skuText = settings.modalShowSku && sku ? `${i18n.sku || 'SKU'}: ${sku}` : '';
                skuEl.textContent = skuText;
                if (skuText) skuEl.setAttribute('title', skuText);
                else skuEl.removeAttribute('title');
            }

            const errEl = dialog.querySelector('[data-oyiso-modal-error]');
            if (errEl) errEl.textContent = modalState.error || '';

            // Update swatches in place without rebuilding DOM (preserves scroll, focus, and smooth CSS transitions)
            (p.attributes || []).forEach(attr => {
                const group = dialog.querySelector(`[data-oyiso-modal-group="${escapeSelector(attr.key)}"]`);
                if (!group) return;
                const chosenSlug = modalState.selected[attr.key] || '';
                const chosenTerm = (attr.terms || []).find(t => t.slug === chosenSlug);
                const valEl = dialog.querySelector(`[data-oyiso-modal-group-val="${escapeSelector(attr.key)}"]`)
                    || group.querySelector('[data-oyiso-modal-group-val]');
                if (valEl) valEl.textContent = chosenTerm ? chosenTerm.label : '';

                group.querySelectorAll('[data-oyiso-modal-swatch]').forEach(btn => {
                    const slug = btn.getAttribute('data-value') || '';
                    const isSel = chosenSlug !== '' && slug === chosenSlug;
                    const status = getTermStatus(p.variations || [], attr.key, slug, modalState.selected);
                    const isOos = status === 'oos';
                    const isUnavailable = status === 'unavailable';
                    const isHiddenOos = isOos && settings.oosBehavior === 'hide';
                    btn.classList.toggle('is-selected', isSel);
                    btn.classList.toggle('is-oos', isOos);
                    btn.classList.toggle('is-unavailable', isUnavailable);
                    btn.setAttribute('aria-checked', isSel ? 'true' : 'false');
                    btn.disabled = isUnavailable || isHiddenOos;
                    syncSwatchTooltip(btn, status === 'available', isUnavailable);
                    const rowOosEl = btn.querySelector('.oyiso-swatch__row-oos');
                    if (rowOosEl) {
                        rowOosEl.textContent = isUnavailable
                            ? (i18n.unavailable || 'Unavailable')
                            : (i18n.outOfStock || 'Out of stock');
                    }
                });
            });

            const minQty = matched && matched.min_qty > 0 ? matched.min_qty : 1;
            const maxQty = matched && matched.max_qty > 0 ? matched.max_qty : 999;
            if (modalState.qty < minQty) modalState.qty = minQty;
            if (modalState.qty > maxQty) modalState.qty = maxQty;

            const qtyWrap = dialog.querySelector('.oyiso-swatch-qty');
            if (qtyWrap) qtyWrap.classList.toggle('is-disabled', isMatchedOos);
            const qtyValEl = dialog.querySelector('[data-oyiso-modal-qty-val]');
            if (qtyValEl) {
                qtyValEl.dataset.min = String(minQty);
                qtyValEl.dataset.max = String(maxQty);
                qtyValEl.disabled = isMatchedOos;
                if (document.activeElement !== qtyValEl) {
                    qtyValEl.value = String(modalState.qty);
                }
            }
            const decBtn = dialog.querySelector('[data-oyiso-modal-qty="-1"]');
            if (decBtn) decBtn.disabled = isMatchedOos || modalState.qty <= minQty;
            const incBtn = dialog.querySelector('[data-oyiso-modal-qty="1"]');
            if (incBtn) incBtn.disabled = isMatchedOos || modalState.qty >= maxQty;

            const submitEl = dialog.querySelector('[data-oyiso-modal-submit]');
            if (submitEl) {
                submitEl.disabled = !ready || modalState.submitting;
                submitEl.classList.toggle('is-loading', Boolean(modalState.submitting));
                if (modalState.submitting) {
                    submitEl.innerHTML = `${SPINNER_ICON_SVG}<span>${escHtml(i18n.adding || 'Adding…')}</span>`;
                } else if (ready) {
                    submitEl.innerHTML = `${CART_ICON_SVG}<span>${escHtml(i18n.addToCart || 'Add to cart')}</span>`;
                } else if (isMatchedOos) {
                    submitEl.innerHTML = `<span>${escHtml(i18n.outOfStock || 'Out of stock')}</span>`;
                } else {
                    submitEl.innerHTML = `<span>${escHtml(i18n.chooseOptions || 'Please select options')}</span>`;
                }
            }
        };

        if (options && options.skipAnimate) {
            runSync();
        } else {
            animateDialogSizeChange(dialog, runSync);
        }
    }

    let modalOpenRafSeq = 0;

    function getModalFocusable(dialog) {
        if (!dialog) return [];
        return Array.from(dialog.querySelectorAll('a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])'))
            .filter(el => el.offsetParent !== null || el.getClientRects().length > 0);
    }

    function cancelSheetDrag() {
        if (!sheetDrag) return;
        const drag = sheetDrag;
        sheetDrag = null;
        unbindSheetDragListeners();
        if (drag.dialog) {
            drag.dialog.classList.remove('is-dragging');
            drag.dialog.style.transform = '';
        }
        if (drag.backdrop) {
            drag.backdrop.classList.remove('is-dragging');
            drag.backdrop.style.opacity = '';
        }
    }

    function renderModal() {
        const root = getModalRoot();
        const dialog = root.querySelector('.oyiso-swatch-modal__dialog');
        if (!dialog) return;

        if (!modalState.open) {
            modalOpenRafSeq += 1;
            clearTimeout(modalSizeTimer);
            modalSizeTimer = null;
            resetDialogSizeStyles(dialog);
            resetBodyHeightAnim(dialog);
            root.classList.remove('is-open');
            root.setAttribute('aria-hidden', 'true');
            document.documentElement.classList.remove('oyiso-swatch-modal-open');
            unlockPageScroll();
            return;
        }

        const wasOpen = root.classList.contains('is-open');

        if (modalState.loading) {
            destroyModalScrollbar();
            delete dialog.dataset.oyisoMountedProduct;
            dialog.innerHTML = `<span class="oyiso-swatch-modal__handle" aria-hidden="true"></span>
                <div class="oyiso-swatch-modal__header">
                    <div class="oyiso-swatch-modal__meta"><h3 id="oyiso-swatch-modal-title" class="oyiso-swatch-modal__title">${escHtml(i18n.selectOptions || 'Select options')}</h3></div>
                    <button type="button" class="oyiso-swatch-modal__close" data-oyiso-modal-close aria-label="${escHtml(i18n.close || 'Close')}">${CLOSE_ICON_SVG}</button>
                </div>
                <div class="oyiso-swatch-modal__loading">${escHtml(i18n.loading || 'Loading options…')}</div>`;
        } else if (!modalState.product) {
            destroyModalScrollbar();
            delete dialog.dataset.oyisoMountedProduct;
            dialog.innerHTML = `<span class="oyiso-swatch-modal__handle" aria-hidden="true"></span>
                <div class="oyiso-swatch-modal__header">
                    <div class="oyiso-swatch-modal__meta"><h3 id="oyiso-swatch-modal-title" class="oyiso-swatch-modal__title">${escHtml(i18n.selectOptions || 'Select options')}</h3></div>
                    <button type="button" class="oyiso-swatch-modal__close" data-oyiso-modal-close aria-label="${escHtml(i18n.close || 'Close')}">${CLOSE_ICON_SVG}</button>
                </div>
                <div class="oyiso-swatch-modal__body"><div class="oyiso-swatch-modal__body-inner"><div class="oyiso-swatch-modal__error">${escHtml(modalState.error || i18n.loadError || 'Unable to load product options.')}</div></div></div>`;
        } else {
            if (
                dialog.dataset.oyisoMountedProduct !== String(modalState.product.product_id)
                || dialog.dataset.oyisoMountedView !== currentModalView
            ) {
                mountModalProduct(dialog, modalState.product);
            }
            syncModalInPlace(dialog);
        }

        if (modalScrollFadeSync) {
            modalScrollFadeSync();
        }
        lockPageScroll();
        document.documentElement.classList.add('oyiso-swatch-modal-open');
        const rafToken = ++modalOpenRafSeq;
        requestAnimationFrame(() => {
            if (!modalState.open || rafToken !== modalOpenRafSeq) return;
            root.classList.add('is-open');
            root.setAttribute('aria-hidden', 'false');
            if (modalScrollFadeSync) {
                modalScrollFadeSync();
            }
            if (!wasOpen && !root.contains(document.activeElement)) {
                if (!dialog.hasAttribute('tabindex')) {
                    dialog.setAttribute('tabindex', '-1');
                }
                if (typeof dialog.focus === 'function') {
                    dialog.focus({ preventScroll: true });
                }
            }
        });
    }

    function closeModal() {
        modalRequestSeq += 1;
        modalOpenRafSeq += 1;
        cancelSheetDrag();
        hideTooltip(true);
        const opener = modalState.opener;
        const root = document.getElementById('oyiso-swatch-modal');
        modalState.open = false;
        modalState.submitting = false;
        modalState.opener = null;
        // Move focus out of modal before setting aria-hidden="true" to avoid Chromium focus-descendant warnings
        if (opener && opener.isConnected && typeof opener.focus === 'function') {
            suppressFocusTooltip = true;
            try {
                opener.focus({ preventScroll: true });
            } finally {
                suppressFocusTooltip = false;
            }
        } else if (root && root.contains(document.activeElement) && typeof document.activeElement.blur === 'function') {
            document.activeElement.blur();
        }
        renderModal();
    }

    function seedModalSelection(product, preselect) {
        const initial = {};
        const variations = product.variations || [];
        if (preselect && preselect.attr && preselect.val) {
            const status = getTermStatus(variations, preselect.attr, preselect.val, initial);
            if (status === 'available' || (status === 'oos' && settings.oosBehavior !== 'hide')) {
                initial[preselect.attr] = preselect.val;
            }
        }
        (product.attributes || []).forEach(attr => {
            if (!initial[attr.key] && attr.default) {
                if (isTermAvailable(variations, attr.key, attr.default, initial)) {
                    initial[attr.key] = attr.default;
                }
            }
        });
        return initial;
    }

    async function openModalForProduct(productId, preselect, opener) {
        const requestToken = ++modalRequestSeq;
        hideTooltip(true);
        const modalTheme = resolveTargetTheme(opener || document.body || document.documentElement);
        const root = getModalRoot();
        applyThemeAttr(root, modalTheme);
        applyThemeAttr(document.getElementById('oyiso-swatch-toast'), modalTheme);
        hydratePreloadedProducts();
        const cached = productCache.get(productId) || null;
        modalState = {
            open: true,
            loading: !cached,
            error: '',
            submitting: false,
            product: cached,
            selected: cached ? seedModalSelection(cached, preselect) : {},
            qty: 1,
            opener: opener || null,
        };
        renderModal();

        if (cached) {
            return;
        }

        let product = null;
        try {
            product = await fetchProductData(productId);
        } catch (err) {
            if (!modalState.open || requestToken !== modalRequestSeq) return;
            modalState.loading = false;
            modalState.error = err.message || i18n.loadError || 'Unable to load product options.';
            renderModal();
            return;
        }

        if (!modalState.open || requestToken !== modalRequestSeq) return;

        modalState.loading = false;
        modalState.product = product;
        modalState.selected = seedModalSelection(product, preselect);
        renderModal();
    }

    // Trigger click handling (toast cart drawer, cards CTA, +N overflow, modal internals)
    document.addEventListener('click', async e => {
        // Close toast
        if (closestEl(e.target, '[data-oyiso-toast-close]')) {
            e.preventDefault();
            hideToast();
            return;
        }

        // Toast "View cart" link: open theme side-cart drawer when available instead of navigating away
        const toastCartLink = closestEl(e.target, '[data-oyiso-toast-cart]');
        if (toastCartLink) {
            if (openThemeCartDrawer()) {
                e.preventDefault();
                hideToast();
            }
            return;
        }

        // Close modal
        if (closestEl(e.target, '[data-oyiso-modal-close]')) {
            e.preventDefault();
            closeModal();
            return;
        }

        // Modal view switcher (Small grid / Large grid / List)
        const viewBtn = closestEl(e.target, 'button[data-oyiso-modal-view]');
        if (viewBtn && modalState.open && modalState.product) {
            e.preventDefault();
            const nextView = viewBtn.getAttribute('data-oyiso-modal-view') || '';
            if (VALID_MODAL_VIEWS.has(nextView) && nextView !== currentModalView) {
                setModalView(nextView, viewBtn.closest('.oyiso-swatch-modal__dialog'));
            }
            return;
        }

        // Modal swatch click
        const modalSwatch = closestEl(e.target, '[data-oyiso-modal-swatch]');
        if (modalSwatch && !modalSwatch.disabled && modalState.product && !modalState.submitting) {
            e.preventDefault();
            handleSwatchClickTooltip(modalSwatch);
            const attrKey = modalSwatch.getAttribute('data-oyiso-modal-swatch') || '';
            const val = modalSwatch.getAttribute('data-value') || '';
            modalState.error = '';
            modalState.selected[attrKey] = modalState.selected[attrKey] === val ? '' : val;

            // Clear any conflicting sibling selection (only when combination does not exist at all)
            (modalState.product.attributes || []).forEach(attr => {
                if (attr.key === attrKey || !modalState.selected[attr.key]) return;
                if (getTermStatus(modalState.product.variations || [], attr.key, modalState.selected[attr.key], modalState.selected) === 'unavailable') {
                    modalState.selected[attr.key] = '';
                }
            });

            renderModal();
            return;
        }

        // Modal quantity click
        const qtyBtn = closestEl(e.target, '[data-oyiso-modal-qty]');
        if (qtyBtn && !qtyBtn.disabled && !modalState.submitting) {
            e.preventDefault();
            const delta = parseInt(qtyBtn.getAttribute('data-oyiso-modal-qty') || '0', 10);
            modalState.qty = Math.max(1, modalState.qty + delta);
            renderModal();
            return;
        }

        // Modal submit Add to Cart
        const submitBtn = closestEl(e.target, '[data-oyiso-modal-submit]');
        if (submitBtn && !submitBtn.disabled && modalState.product && !modalState.submitting) {
            e.preventDefault();
            const matched = findExactVariation(modalState.product.variations || [], modalState.product.attributes || [], modalState.selected);
            if (!matched || !isVariationReady(matched)) return;

            const submitToken = modalRequestSeq;
            modalState.submitting = true;
            modalState.error = '';
            renderModal();

            const afterMode = settings.afterAddToCart || 'drawer';
            hideTooltip(true);
            try {
                await ajaxAddToCart(
                    modalState.product.product_id,
                    matched.variation_id,
                    modalState.selected,
                    modalState.qty,
                    submitBtn,
                    afterMode === 'drawer'
                        ? null
                        : () => {
                            if (modalState.open && submitToken === modalRequestSeq) {
                                closeModal();
                            }
                        }
                );
                if (modalState.open && submitToken === modalRequestSeq) {
                    if (afterMode === 'drawer') {
                        modalState.submitting = false;
                        modalState.error = '';
                        renderModal();
                    } else {
                        closeModal();
                    }
                }
                if (afterMode === 'stay') {
                    showToast(i18n.added || 'Added to cart', true);
                }
            } catch (err) {
                const errMsg = (typeof err === 'string' ? err : (err && err.message)) || i18n.loadError || 'Add to cart failed.';
                if (modalState.open && submitToken === modalRequestSeq) {
                    modalState.submitting = false;
                    modalState.error = errMsg;
                    renderModal();
                } else {
                    showToast(errMsg, false);
                }
            }
            return;
        }

        // Product card CTA / +N trigger
        const trigger = closestEl(e.target, '[data-oyiso-swatch-trigger]');
        if (!trigger) return;

        const productId = parseInt(trigger.getAttribute('data-oyiso-swatch-trigger') || '0', 10);
        if (!productId) return;

        const mode = trigger.getAttribute('data-oyiso-swatch-mode') || settings.cardMode;
        const card = findCardRoot(trigger);
        const isMoreBtn = trigger.classList.contains('oyiso-swatch--more');

        // Hybrid mode: if user already picked a ready variation on the card, bottom CTA adds directly to cart (while +N still opens modal)
        if (mode === 'hybrid' && !isMoreBtn && card) {
            const hybridBox = card.querySelector(`.oyiso-card-swatches--hybrid[data-oyiso-card-swatches="${productId}"]`);
            const readyVariationId = hybridBox ? parseInt(hybridBox.dataset.oyisoReadyVariationId || '0', 10) : 0;
            if (hybridBox && readyVariationId > 0 && hybridBox.dataset.oyisoPreselectAttr && hybridBox.dataset.oyisoPreselectVal) {
                e.preventDefault();
                if (trigger.dataset.oyisoBusy === '1') return;
                trigger.dataset.oyisoBusy = '1';
                trigger.classList.remove('added');
                trigger.classList.add('loading');
                try {
                    const attrs = { [hybridBox.dataset.oyisoPreselectAttr]: hybridBox.dataset.oyisoPreselectVal };
                    await ajaxAddToCart(productId, readyVariationId, attrs, 1, trigger);
                    if ((settings.afterAddToCart || 'drawer') === 'stay') {
                        showToast(i18n.added || 'Added to cart', true);
                    }
                } catch (err) {
                    showToast(err.message || i18n.loadError || 'Add to cart failed.', false);
                } finally {
                    trigger.dataset.oyisoBusy = '0';
                    trigger.classList.remove('loading', 'added');
                }
                return;
            }
        }

        // Inline mode: direct AJAX add to cart when ready; otherwise open modal as helpful fallback
        if (mode === 'inline') {
            const inlineContainer = card ? card.querySelector(`.oyiso-card-swatches--inline[data-oyiso-card-swatches="${productId}"]`) : null;
            if (inlineContainer) {
                const st = getInlineCardState(inlineContainer);
                if (st.matched) {
                    e.preventDefault();
                    if (trigger.dataset.oyisoBusy === '1') return;
                    trigger.dataset.oyisoBusy = '1';
                    trigger.classList.remove('added');
                    trigger.classList.add('loading');
                    try {
                        await ajaxAddToCart(productId, st.matched.id, st.selected, 1, trigger);
                        if ((settings.afterAddToCart || 'drawer') === 'stay') {
                            showToast(i18n.added || 'Added to cart', true);
                        }
                    } catch (err) {
                        showToast(err.message || i18n.loadError || 'Add to cart failed.', false);
                    } finally {
                        trigger.dataset.oyisoBusy = '0';
                        trigger.classList.remove('loading', 'added');
                    }
                    return;
                }
            }
        }

        // Hybrid / Modal / Incomplete-inline -> open Quick-Select Modal
        e.preventDefault();
        let preselect = null;
        if (card) {
            const cardBox = card.querySelector(`.oyiso-card-swatches[data-oyiso-card-swatches="${productId}"]`);
            if (cardBox && cardBox.dataset.oyisoPreselectAttr && cardBox.dataset.oyisoPreselectVal) {
                preselect = {
                    attr: cardBox.dataset.oyisoPreselectAttr,
                    val: cardBox.dataset.oyisoPreselectVal,
                };
            }
        }
        openModalForProduct(productId, preselect, trigger);
    });

    // Direct numeric editing on modal quantity input
    function commitModalQtyInput(input, clampEmpty) {
        const minQty = parseInt(input.dataset.min || '1', 10) || 1;
        const maxQty = parseInt(input.dataset.max || '999', 10) || 999;
        const digits = String(input.value || '').replace(/[^\d]/g, '');
        if (digits === '') {
            if (clampEmpty) {
                modalState.qty = minQty;
                input.value = String(minQty);
                const root = document.getElementById('oyiso-swatch-modal');
                const dialog = root && root.querySelector('.oyiso-swatch-modal__dialog');
                if (dialog) syncModalInPlace(dialog);
            } else if (input.value !== '') {
                input.value = '';
            }
            return;
        }
        const raw = parseInt(digits, 10) || 0;
        if (!clampEmpty && raw < minQty) {
            if (input.value !== digits) {
                input.value = digits;
            }
            return;
        }
        const parsed = Math.max(minQty, Math.min(maxQty, raw || minQty));
        modalState.qty = parsed;
        if (clampEmpty || input.value !== String(parsed)) {
            input.value = String(parsed);
        }
        const root = document.getElementById('oyiso-swatch-modal');
        const dialog = root && root.querySelector('.oyiso-swatch-modal__dialog');
        if (dialog) syncModalInPlace(dialog);
    }

    document.addEventListener('input', e => {
        const input = closestEl(e.target, '[data-oyiso-modal-qty-val]');
        if (!input) return;
        commitModalQtyInput(input, false);
    });

    document.addEventListener('blur', e => {
        const input = closestEl(e.target, '[data-oyiso-modal-qty-val]');
        if (!input) return;
        commitModalQtyInput(input, true);
    }, true);

    document.addEventListener('keydown', e => {
        const input = closestEl(e.target, '[data-oyiso-modal-qty-val]');
        if (input) {
            if (e.key === 'ArrowUp' || e.key === 'ArrowDown') {
                e.preventDefault();
                const delta = e.key === 'ArrowUp' ? 1 : -1;
                modalState.qty = Math.max(1, modalState.qty + delta);
                renderModal();
                input.value = String(modalState.qty);
                return;
            }
            if (e.key === 'Enter') {
                e.preventDefault();
                commitModalQtyInput(input, true);
                input.blur();
                return;
            }
        }
        if (e.key === 'Tab' && modalState.open && !isThemeCartDrawerOpen()) {
            const root = document.getElementById('oyiso-swatch-modal');
            const dialog = root && root.querySelector('.oyiso-swatch-modal__dialog');
            const focusables = getModalFocusable(dialog);
            if (focusables.length > 0) {
                const first = focusables[0];
                const last = focusables[focusables.length - 1];
                if (e.shiftKey && (document.activeElement === first || !dialog.contains(document.activeElement))) {
                    e.preventDefault();
                    last.focus();
                } else if (!e.shiftKey && (document.activeElement === last || !dialog.contains(document.activeElement))) {
                    e.preventDefault();
                    first.focus();
                }
            }
            return;
        }
        if (e.key === 'Escape' && modalState.open && !isThemeCartDrawerOpen()) {
            closeModal();
        }
    });

    // Mobile bottom-sheet swipe-down-to-close gesture (listeners attach only while dragging so idle pages keep compositor scroll)
    let sheetDrag = null;
    let sheetDragBoundMode = '';
    let suppressBodyClickUntil = 0;

    function isMobileSheetMode() {
        return Boolean(window.matchMedia && window.matchMedia('(max-width: 639px)').matches);
    }

    function getModalBodyScrollTop(bodyEl) {
        if (!bodyEl) return 0;
        const vp = modalScrollbar ? modalScrollbar.elements().viewport : (bodyEl.querySelector('[data-overlayscrollbars-viewport]') || bodyEl);
        return vp ? vp.scrollTop : 0;
    }

    function onSheetPointerMove(e) {
        if (!sheetDrag || sheetDrag.mode !== 'pointer') return;
        if (sheetDrag.pointerId !== undefined && e.pointerId !== sheetDrag.pointerId) return;
        moveSheetDrag(e.clientX, e.clientY, e);
    }

    function onSheetPointerEnd(e) {
        if (!sheetDrag || sheetDrag.mode !== 'pointer') return;
        if (sheetDrag.pointerId !== undefined && e.pointerId !== sheetDrag.pointerId) return;
        endSheetDrag();
    }

    function onSheetTouchMove(e) {
        if (!sheetDrag || sheetDrag.mode !== 'touch' || !e.touches) return;
        let touch = null;
        for (let i = 0; i < e.touches.length; i++) {
            if (sheetDrag.touchId === undefined || e.touches[i].identifier === sheetDrag.touchId) {
                touch = e.touches[i];
                break;
            }
        }
        if (!touch) return;
        moveSheetDrag(touch.clientX, touch.clientY, e);
    }

    function onSheetTouchEnd(e) {
        if (!sheetDrag || sheetDrag.mode !== 'touch') return;
        if (e.changedTouches && sheetDrag.touchId !== undefined) {
            let matched = false;
            for (let i = 0; i < e.changedTouches.length; i++) {
                if (e.changedTouches[i].identifier === sheetDrag.touchId) {
                    matched = true;
                    break;
                }
            }
            if (!matched) return;
        }
        endSheetDrag();
    }

    function onSheetTouchCancel() {
        if (!sheetDrag || sheetDrag.mode !== 'touch') return;
        endSheetDrag();
    }

    function unbindSheetDragListeners() {
        if (sheetDragBoundMode === 'pointer') {
            document.removeEventListener('pointermove', onSheetPointerMove);
            document.removeEventListener('pointerup', onSheetPointerEnd);
            document.removeEventListener('pointercancel', onSheetPointerEnd);
        } else if (sheetDragBoundMode === 'touch') {
            document.removeEventListener('touchmove', onSheetTouchMove);
            document.removeEventListener('touchend', onSheetTouchEnd);
            document.removeEventListener('touchcancel', onSheetTouchCancel);
        }
        sheetDragBoundMode = '';
    }

    function bindSheetDragListeners(mode) {
        unbindSheetDragListeners();
        sheetDragBoundMode = mode;
        if (mode === 'pointer') {
            document.addEventListener('pointermove', onSheetPointerMove, { passive: false });
            document.addEventListener('pointerup', onSheetPointerEnd);
            document.addEventListener('pointercancel', onSheetPointerEnd);
        } else if (mode === 'touch') {
            document.addEventListener('touchmove', onSheetTouchMove, { passive: false });
            document.addEventListener('touchend', onSheetTouchEnd);
            document.addEventListener('touchcancel', onSheetTouchCancel);
        }
    }

    function beginSheetDrag(clientX, clientY, options) {
        const root = document.getElementById('oyiso-swatch-modal');
        if (!root || !modalState.open) return;
        const dialog = root.querySelector('.oyiso-swatch-modal__dialog');
        const backdrop = root.querySelector('.oyiso-swatch-modal__backdrop');
        if (!dialog) return;

        const mode = (options && options.mode) || 'pointer';
        const fromBody = Boolean(options && options.fromBody);
        sheetDrag = {
            mode,
            pointerId: options ? options.pointerId : undefined,
            touchId: options ? options.touchId : undefined,
            bodyEl: options ? options.bodyEl : null,
            startX: clientX,
            startY: clientY,
            lastY: clientY,
            activateOffset: 0,
            maxDragY: 0,
            startTime: Date.now(),
            active: !fromBody,
            fromBody,
            dialog,
            backdrop,
            height: dialog.offsetHeight || 360,
        };
        bindSheetDragListeners(mode);
        if (!fromBody) {
            dialog.classList.add('is-dragging');
            if (backdrop) backdrop.classList.add('is-dragging');
        }
    }

    function moveSheetDrag(clientX, clientY, e) {
        if (!sheetDrag) return;
        const dx = clientX - sheetDrag.startX;
        const dy = clientY - sheetDrag.startY;
        sheetDrag.lastY = clientY;

        if (!sheetDrag.active) {
            if (Math.abs(dx) > Math.abs(dy) && Math.abs(dx) > 4) {
                sheetDrag = null;
                unbindSheetDragListeners();
                return;
            }
            if (dy < -2) {
                // User is scrolling body downward - yield immediately to native scroll
                sheetDrag = null;
                unbindSheetDragListeners();
                return;
            }
            if (dy > 1) {
                if (sheetDrag.fromBody && getModalBodyScrollTop(sheetDrag.bodyEl) > 0) {
                    sheetDrag = null;
                    unbindSheetDragListeners();
                    return;
                }
                if (e && e.cancelable) e.preventDefault();
                sheetDrag.active = true;
                sheetDrag.activateOffset = dy;
                sheetDrag.dialog.classList.add('is-dragging');
                if (sheetDrag.backdrop) sheetDrag.backdrop.classList.add('is-dragging');
            } else {
                return;
            }
        }

        if (e && e.cancelable) e.preventDefault();
        hideTooltip(true);

        const rawDrag = dy - sheetDrag.activateOffset;
        if (rawDrag > sheetDrag.maxDragY) sheetDrag.maxDragY = rawDrag;
        const offset = rawDrag >= 0 ? rawDrag : Math.max(-14, rawDrag * 0.15);
        sheetDrag.dialog.style.transform = `translate3d(0, ${Math.round(offset)}px, 0)`;
        if (sheetDrag.backdrop && rawDrag > 0) {
            const ratio = Math.max(0.15, 1 - rawDrag / Math.max(220, sheetDrag.height));
            sheetDrag.backdrop.style.opacity = String(ratio);
        }
    }

    function endSheetDrag() {
        if (!sheetDrag) return;
        const drag = sheetDrag;
        sheetDrag = null;
        unbindSheetDragListeners();

        const dy = Math.max(0, drag.lastY - drag.startY - drag.activateOffset);
        const elapsed = Math.max(1, Date.now() - drag.startTime);
        const velocity = dy / elapsed;
        const threshold = Math.min(110, Math.max(64, drag.height * 0.28));
        const shouldClose = drag.active && (dy > threshold || (dy > 32 && velocity > 0.45));

        if (drag.fromBody && drag.active && drag.maxDragY > 8) {
            suppressBodyClickUntil = Date.now() + 260;
        }

        drag.dialog.classList.remove('is-dragging');
        if (drag.backdrop) drag.backdrop.classList.remove('is-dragging');
        drag.dialog.style.transform = '';
        if (drag.backdrop) drag.backdrop.style.opacity = '';

        if (shouldClose) {
            closeModal();
        }
    }

    document.addEventListener('click', e => {
        if (suppressBodyClickUntil && Date.now() < suppressBodyClickUntil) {
            if (closestEl(e.target, '.oyiso-swatch-modal__body')) {
                e.preventDefault();
                e.stopImmediatePropagation();
            }
        }
    }, true);

    // Handle & header drag via pointer events (supports both touch and mouse on touch-action: none regions)
    document.addEventListener('pointerdown', e => {
        if (!modalState.open || !isMobileSheetMode()) return;
        if (sheetDrag && sheetDrag.mode === 'touch') return;
        if (e.button && e.button !== 0) return;
        const target = e.target;
        if (!target || !target.closest) return;
        if (target.closest('button, a, input, select, textarea')) return;

        const onHandle = Boolean(target.closest('.oyiso-swatch-modal__handle'));
        const onHeader = Boolean(target.closest('.oyiso-swatch-modal__header, .oyiso-swatch-modal__pinned-head'));
        if (onHandle || onHeader) {
            beginSheetDrag(e.clientX, e.clientY, { mode: 'pointer', pointerId: e.pointerId, fromBody: false });
        }
    });

    // Body drag via touch events so touchmove (passive: false) attaches only during active drag at scrollTop === 0
    document.addEventListener('touchstart', e => {
        if (!modalState.open || !isMobileSheetMode()) return;
        if (!e.touches || e.touches.length !== 1) return;
        const target = e.target;
        if (!target || !target.closest) return;
        if (target.closest('input, select, textarea')) return;

        const bodyEl = target.closest('.oyiso-swatch-modal__body');
        if (!bodyEl || getModalBodyScrollTop(bodyEl) > 0) return;

        const touch = e.touches[0];
        beginSheetDrag(touch.clientX, touch.clientY, {
            mode: 'touch',
            touchId: touch.identifier,
            fromBody: true,
            bodyEl,
        });
    }, { passive: true });

    // Intercept single-product variable form submit so it obeys after_add_to_cart (stay toast / cart drawer / redirect) cleanly across themes
    document.addEventListener('submit', async e => {
        const form = e.target;
        if (!form || !form.matches || !form.matches('form.variations_form')) return;
        if (!form.querySelector('.oyiso-swatch-field')) return;
        if (e.submitter && e.submitter.classList) {
            if (e.submitter.classList.contains('wd-buy-now-btn') || !e.submitter.classList.contains('single_add_to_cart_button')) {
                return;
            }
        }

        const hasCustomFormField = Array.from(form.querySelectorAll('input[name], select[name], textarea[name]')).some(el => {
            if (el.disabled) return false;
            const n = String(el.name || '');
            if (!n || n === 'add-to-cart' || n === 'product_id' || n === 'variation_id' || n === 'quantity') return false;
            if (n.startsWith('attribute_') || n.startsWith('oyiso_') || n.startsWith('_wp')) return false;
            return true;
        });
        if (hasCustomFormField) return;

        const submitBtn = form.querySelector('.single_add_to_cart_button');
        if (submitBtn && (submitBtn.disabled || submitBtn.classList.contains('disabled') || submitBtn.classList.contains('wc-variation-selection-needed') || submitBtn.classList.contains('wc-variation-is-unavailable'))) {
            return;
        }

        const varInput = form.querySelector('input[name="variation_id"]');
        const variationId = varInput ? parseInt(varInput.value || '0', 10) : 0;
        const prodInput = form.querySelector('input[name="product_id"], input[name="add-to-cart"]');
        const productId = (prodInput ? parseInt(prodInput.value || '0', 10) : 0)
            || parseInt(form.getAttribute('data-product_id') || '0', 10);
        if (!productId || !variationId) return;

        e.preventDefault();
        e.stopImmediatePropagation();
        e.stopPropagation();

        if (form.dataset.oyisoBusy === '1') return;
        form.dataset.oyisoBusy = '1';

        const qtyInput = form.querySelector('input[name="quantity"]');
        const qty = Math.max(1, parseInt((qtyInput && qtyInput.value) || '1', 10) || 1);
        const attrs = {};
        form.querySelectorAll('select[name^="attribute_"]').forEach(sel => {
            if (sel.name && sel.value) attrs[sel.name] = sel.value;
        });

        if (submitBtn) {
            submitBtn.classList.remove('added');
            submitBtn.classList.add('loading');
        }

        try {
            await ajaxAddToCart(productId, variationId, attrs, qty, submitBtn);
            if ((settings.afterAddToCart || 'drawer') === 'stay') {
                showToast(i18n.added || 'Added to cart', true);
            }
        } catch (err) {
            showToast(err.message || i18n.loadError || 'Add to cart failed.', false);
        } finally {
            form.dataset.oyisoBusy = '0';
            if (submitBtn) {
                submitBtn.classList.remove('loading', 'added');
            }
        }
    }, true);

    // Boot single product forms & inline cards immediately, on DOMContentLoaded, and after AJAX / Quick View updates
    initDynamicElements();
    if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', initDynamicElements);
    }
    if (window.jQuery) {
        window.jQuery(document).on(
            'wc_variation_form quick-view-displayed wood-images-loaded wdShopPageInit facetwp-loaded post-load elementor/popup/show',
            initDynamicElements
        );
    }
    document.addEventListener('wc_variation_form', initDynamicElements);
    document.addEventListener('blocksy:frontend:init', initDynamicElements);
})();
