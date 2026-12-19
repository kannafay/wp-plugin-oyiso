(function () {
    'use strict';

    const config = window.oyisoCompliancePopup || {};
    const BOT_UA_RE = /googlebot|bingbot|slurp|duckduckbot|baiduspider|yandex(?:bot|images|mobilebot|media)|sogou|exabot|facebot|facebookexternalhit|ia_archiver|applebot|twitterbot|linkedinbot|pinterest(?:bot)?|ahrefsbot|semrushbot|mj12bot|dotbot|rogerbot|gptbot|oai-searchbot|claudebot|anthropic-ai|perplexitybot|bytespider|petalbot|screaming\s*frog|chrome-lighthouse|pagespeed/i;
    const AGE_KEY = config.ageCookieName || 'oyiso_age_verified';
    const CONSENT_KEY = config.consentCookieName || 'oyiso_cookie_consent';
    const CLOSE_MS = 160;

    function isCrawler() {
        return Boolean(config.seoAllowBots) && BOT_UA_RE.test(String(navigator.userAgent || ''));
    }

    function readCookie(name) {
        const prefix = name + '=';
        const parts = String(document.cookie || '').split(';');
        for (let i = 0; i < parts.length; i++) {
            const item = parts[i].trim();
            if (item.indexOf(prefix) === 0) {
                return decodeURIComponent(item.slice(prefix.length));
            }
        }
        return '';
    }

    function writeCookie(name, value, days) {
        let str = name + '=' + encodeURIComponent(value) + '; path=/; SameSite=Lax';
        if (typeof days === 'number' && days > 0) {
            str += '; max-age=' + Math.round(days * 86400);
        }
        if (config.secure || window.location.protocol === 'https:') {
            str += '; Secure';
        }
        document.cookie = str;
    }

    function readStored(name, allowSessionOnly) {
        const cookieVal = readCookie(name);
        if (cookieVal) return cookieVal;

        try {
            const storage = allowSessionOnly ? window.sessionStorage : window.localStorage;
            const raw = storage?.getItem(name);
            if (!raw) return '';
            const parsed = JSON.parse(raw);
            if (!parsed || typeof parsed.v !== 'string') return '';
            if (parsed.exp && Date.now() > parsed.exp) {
                storage.removeItem(name);
                return '';
            }
            return parsed.v;
        } catch {
            return '';
        }
    }

    function writeStored(name, value, days) {
        writeCookie(name, value, days);
        try {
            const sessionOnly = !(typeof days === 'number' && days > 0);
            const storage = sessionOnly ? window.sessionStorage : window.localStorage;
            const payload = {
                v: value,
                exp: sessionOnly ? 0 : Date.now() + Math.round(days * 86400 * 1000),
            };
            storage?.setItem(name, JSON.stringify(payload));
        } catch {
            // Storage may be unavailable in private browsing modes.
        }
    }

    function dispatchEvent(type, status) {
        window.dispatchEvent(new CustomEvent('oyiso:compliance', {
            detail: { type, status },
        }));
    }

    function isReducedMotion() {
        return Boolean(window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches);
    }

    function openDialog(el) {
        if (!el) return;
        el.classList.remove('is-closing');
        if (el.tagName === 'DIALOG') {
            if (!el.open) {
                if (typeof el.showModal === 'function') {
                    el.showModal();
                } else {
                    el.setAttribute('open', '');
                }
            }
            if (typeof el.focus === 'function') {
                el.focus({ preventScroll: true });
            }
            document.documentElement.classList.add('oyiso-compliance-open');
        } else {
            el.hidden = false;
        }
    }

    function closeDialog(el, afterClose) {
        if (!el) {
            if (afterClose) afterClose();
            return;
        }
        const finish = () => {
            el.classList.remove('is-closing');
            if (el.tagName === 'DIALOG') {
                if (typeof el.close === 'function' && el.open) {
                    el.close();
                } else {
                    el.removeAttribute('open');
                }
                const anyOpenModal = document.querySelector('dialog.oyiso-compliance-dialog[open]');
                if (!anyOpenModal) {
                    document.documentElement.classList.remove('oyiso-compliance-open');
                }
            } else {
                el.hidden = true;
            }
            if (afterClose) afterClose();
        };

        if (isReducedMotion()) {
            finish();
            return;
        }

        el.classList.add('is-closing');
        window.setTimeout(finish, CLOSE_MS);
    }

    function init() {
        const root = document.querySelector('[data-oyiso-compliance-root]');
        if (!root || isCrawler()) return;

        const ageDialog = root.querySelector('[data-oyiso-compliance-age]');
        const cookieEl = root.querySelector('[data-oyiso-compliance-cookie]');
        const ageDays = Number(config.ageRememberDays ?? 30);
        const cookieDays = Number(config.cookieRememberDays ?? 180);

        const isAgeVerified = () => readStored(AGE_KEY, ageDays <= 0) === '1';
        const getCookieConsent = () => readStored(CONSENT_KEY, false);

        const maybeOpenCookie = () => {
            if (!config.cookieEnabled || !cookieEl) return;
            if (getCookieConsent()) return;
            openDialog(cookieEl);
        };

        if (ageDialog) {
            // Prevent Escape key dismissal on mandatory age gate.
            ageDialog.addEventListener('cancel', event => {
                event.preventDefault();
            });

            const mainPane = ageDialog.querySelector('[data-oyiso-age-main]');
            const deniedPane = ageDialog.querySelector('[data-oyiso-age-denied]');
            const confirmBtn = ageDialog.querySelector('[data-oyiso-age-confirm]');
            const denyBtn = ageDialog.querySelector('[data-oyiso-age-deny]');
            const retryBtn = ageDialog.querySelector('[data-oyiso-age-retry]');

            confirmBtn?.addEventListener('click', () => {
                writeStored(AGE_KEY, '1', ageDays);
                dispatchEvent('age', 'verified');
                closeDialog(ageDialog, maybeOpenCookie);
            });

            denyBtn?.addEventListener('click', () => {
                dispatchEvent('age', 'denied');
                const denyUrl = typeof config.denyUrl === 'string' ? config.denyUrl.trim() : '';
                if (denyUrl) {
                    window.location.assign(denyUrl);
                    return;
                }
                if (mainPane) mainPane.hidden = true;
                if (deniedPane) deniedPane.hidden = false;
                retryBtn?.focus();
            });

            retryBtn?.addEventListener('click', () => {
                if (deniedPane) deniedPane.hidden = true;
                if (mainPane) mainPane.hidden = false;
                confirmBtn?.focus();
            });
        }

        if (cookieEl) {
            if (cookieEl.tagName === 'DIALOG') {
                cookieEl.addEventListener('cancel', event => {
                    event.preventDefault();
                });
            }

            const acceptBtn = cookieEl.querySelector('[data-oyiso-cookie-accept]');
            const rejectBtn = cookieEl.querySelector('[data-oyiso-cookie-reject]');

            acceptBtn?.addEventListener('click', () => {
                writeStored(CONSENT_KEY, 'accepted', cookieDays);
                dispatchEvent('cookie', 'accepted');
                closeDialog(cookieEl);
            });

            rejectBtn?.addEventListener('click', () => {
                writeStored(CONSENT_KEY, 'rejected', cookieDays);
                dispatchEvent('cookie', 'rejected');
                closeDialog(cookieEl);
            });
        }

        // Delegated trigger for sites/privacy pages that want a "Cookie Settings" button.
        document.addEventListener('click', event => {
            const trigger = event.target && event.target.closest ? event.target.closest('[data-oyiso-cookie-reopen]') : null;
            if (!trigger || !cookieEl) return;
            event.preventDefault();
            openDialog(cookieEl);
        });

        window.oyisoCompliance = {
            getAgeStatus: () => (isAgeVerified() ? 'verified' : 'pending'),
            getCookieConsent: () => getCookieConsent() || 'unset',
            reopenCookieConsent: () => {
                if (cookieEl) openDialog(cookieEl);
            },
        };

        if (config.ageEnabled && ageDialog && !isAgeVerified()) {
            openDialog(ageDialog);
            return;
        }

        maybeOpenCookie();
    }

    if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', init, { once: true });
    } else {
        init();
    }
})();
