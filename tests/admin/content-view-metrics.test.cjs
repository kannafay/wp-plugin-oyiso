const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { JSDOM } = require('jsdom');

const rootDir = path.resolve(__dirname, '..', '..');
const pollingScriptPath = path.join(rootDir, 'src', 'code-analytics', 'content-view-metrics', 'assets', 'js', 'admin-polling.js');
const modulePhpPath = path.join(rootDir, 'src', 'code-analytics', 'content-view-metrics', 'index.php');

function createPollingHarness(t, { initialHtml, config = {} } = {}) {
    const dom = new JSDOM(`<!doctype html><html><body>${initialHtml}</body></html>`, {
        url: 'http://vape.local/wp-admin/edit.php?post_type=page',
        runScripts: 'outside-only',
        pretendToBeVisual: true,
    });
    const { window } = dom;
    t.after(() => window.close());

    let hidden = false;
    Object.defineProperty(window.document, 'hidden', {
        configurable: true,
        get: () => hidden,
    });

    const timers = [];
    let nextTimerId = 1;
    window.setTimeout = (fn, delay) => {
        const id = nextTimerId++;
        timers.push({ id, fn, delay, cleared: false });
        return id;
    };
    window.clearTimeout = id => {
        const entry = timers.find(item => item.id === id);
        if (entry) entry.cleared = true;
    };

    const requests = [];
    function jQuery(input) {
        let elements = [];
        if (typeof input === 'string') {
            const tpl = window.document.createElement('template');
            tpl.innerHTML = input.trim();
            elements = [...tpl.content.children];
        } else if (input && input.nodeType) {
            elements = [input];
        }
        return {
            length: elements.length,
            elements,
            addClass(cls) {
                elements.forEach(el => el.classList.add(cls));
                return this;
            },
            removeClass(cls) {
                elements.forEach(el => el.classList.remove(cls));
                return this;
            },
            replaceWith($next) {
                if (elements[0] && $next.elements && $next.elements[0]) {
                    elements[0].replaceWith($next.elements[0]);
                }
                return this;
            },
        };
    }

    jQuery.ajax = options => {
        let doneCb = null;
        let failCb = null;
        let alwaysCb = null;
        let aborted = false;
        const req = {
            options,
            aborted: false,
            done(cb) { doneCb = cb; return req; },
            fail(cb) { failCb = cb; return req; },
            always(cb) { alwaysCb = cb; return req; },
            abort() {
                aborted = true;
                req.aborted = true;
                if (failCb) failCb({ status: 0 }, 'abort');
                if (alwaysCb) alwaysCb();
            },
            resolve(payload) {
                if (aborted) return;
                if (doneCb) doneCb(payload);
                if (alwaysCb) alwaysCb();
            },
            reject(xhr, status = 'error') {
                if (aborted) return;
                if (failCb) failCb(xhr, status);
                if (alwaysCb) alwaysCb();
            },
        };
        requests.push(req);
        return req;
    };

    window.jQuery = jQuery;
    window.oyisoContentViewMetricsPolling = {
        ajaxUrl: '/wp-admin/admin-ajax.php',
        action: 'oyiso_content_view_metrics_poll',
        nonce: 'nonce-1',
        postType: 'page',
        pollInterval: 5000,
        requestTimeout: 10000,
        retryDelay: 5000,
        ...config,
    };

    const code = fs.readFileSync(pollingScriptPath, 'utf8');
    const context = dom.getInternalVMContext();
    vm.runInContext(code, context, { filename: pollingScriptPath });

    const runNextTimer = () => {
        const entry = timers.find(item => !item.cleared);
        if (!entry) return null;
        entry.cleared = true;
        entry.fn();
        return entry;
    };

    return {
        window,
        document: window.document,
        timers,
        requests,
        runNextTimer,
        activeTimers: () => timers.filter(item => !item.cleared),
        setHidden(value) {
            hidden = value;
            window.document.dispatchEvent(new window.Event('visibilitychange'));
        },
    };
}

test('admin-polling defers replacement while focused or hovered and highlights updated cells', t => {
    const html = `
        <span class="oyiso-view-metrics" data-oyiso-view-metrics data-post-id="11" data-metrics-hash="h1">
            <span class="oyiso-view-tooltip-point" tabindex="0"></span>
            <span class="oyiso-view-total"><strong>10</strong></span>
        </span>
        <span class="oyiso-view-metrics" data-oyiso-view-metrics data-post-id="12" data-metrics-hash="h2">
            <span class="oyiso-view-total"><strong>20</strong></span>
        </span>
    `;
    const h = createPollingHarness(t, { initialHtml: html });

    // Focus point inside post 11 so its DOM should not be torn down mid-inspection
    const focusedPoint = h.document.querySelector('[data-post-id="11"] .oyiso-view-tooltip-point');
    focusedPoint.focus();
    assert.equal(h.document.activeElement, focusedPoint);

    const firstTimer = h.runNextTimer();
    assert.equal(firstTimer.delay, 5000);
    assert.equal(h.requests.length, 1);
    assert.deepEqual(Array.from(h.requests[0].options.data.post_ids), ['11', '12']);

    h.requests[0].resolve({
        success: true,
        data: {
            items: {
                11: { html: '<span class="oyiso-view-metrics" data-oyiso-view-metrics data-post-id="11" data-metrics-hash="h1-new"><span class="oyiso-view-total"><strong>11</strong></span></span>' },
                12: { html: '<span class="oyiso-view-metrics" data-oyiso-view-metrics data-post-id="12" data-metrics-hash="h2-new"><span class="oyiso-view-total"><strong>25</strong></span></span>' },
            },
        },
    });

    // Post 11 stayed intact while focused; post 12 replaced with .is-updated
    assert.equal(h.document.querySelector('[data-post-id="11"]').getAttribute('data-metrics-hash'), 'h1');
    const updated12 = h.document.querySelector('[data-post-id="12"]');
    assert.equal(updated12.getAttribute('data-metrics-hash'), 'h2-new');
    assert.equal(updated12.classList.contains('is-updated'), true);

    // 900ms timer clears .is-updated class
    const clearHighlightTimer = h.activeTimers().find(item => item.delay === 900);
    assert.ok(clearHighlightTimer, 'schedules 900ms highlight cleanup');
    clearHighlightTimer.cleared = true;
    clearHighlightTimer.fn();
    assert.equal(updated12.classList.contains('is-updated'), false);
});

test('admin-polling backs off on transient errors, aborts on hidden, and stops on 403', t => {
    const html = '<span class="oyiso-view-metrics" data-oyiso-view-metrics data-post-id="7" data-metrics-hash="h7"></span>';
    const h = createPollingHarness(t, { initialHtml: html });

    // Poll 1 -> transient 500 -> retryDelay * 2^0 = 5000
    h.runNextTimer();
    h.requests[0].reject({ status: 500 }, 'error');
    assert.equal(h.activeTimers()[0].delay, 5000);

    // Poll 2 -> transient 500 -> retryDelay * 2^1 = 10000
    h.runNextTimer();
    h.requests[1].reject({ status: 500 }, 'error');
    assert.equal(h.activeTimers()[0].delay, 10000);

    // Poll 3 -> start request, then hide document -> aborts without scheduling
    h.runNextTimer();
    assert.equal(h.requests.length, 3);
    h.setHidden(true);
    assert.equal(h.requests[2].aborted, true);
    assert.equal(h.activeTimers().length, 0);

    // Unhide -> prompt refresh <= 800ms
    h.setHidden(false);
    assert.equal(h.activeTimers().length, 1);
    assert.equal(h.activeTimers()[0].delay, 800);

    // Poll 4 -> 403 Forbidden -> permanently stopped
    h.runNextTimer();
    h.requests[3].reject({ status: 403 }, 'error');
    assert.equal(h.activeTimers().length, 0);
    h.setHidden(false);
    assert.equal(h.activeTimers().length, 0);
});

test('content-view-metrics PHP config wires tab icons, cascading switches, and smooth shadcn-style 96x28 area sparkline', () => {
    const php = fs.readFileSync(modulePhpPath, 'utf8');

    assert.match(php, /'icon'\s*=>\s*'fas fa-thumbtack'/);
    assert.match(php, /'icon'\s*=>\s*'fas fa-box'/);
    assert.match(php, /'icon'\s*=>\s*'fas fa-file'/);

    for (const type of ['post', 'product', 'page']) {
        assert.match(php, new RegExp(`'nest'\\s*=>\\s*false,[\\s\\S]{0,120}'dependency'\\s*=>\\s*\\['oyiso_content_view_metrics_${type}_enabled',\\s*'==',\\s*true\\]`));
        assert.match(php, new RegExp(`'nest'\\s*=>\\s*false,[\\s\\S]{0,240}\\['oyiso_content_view_metrics_${type}_show_column',\\s*'==',\\s*true\\]`));
    }

    assert.match(php, /private static function getVisibleColumnPostTypes\(\): array/);
    assert.match(php, /viewBox="0 0 96 28"/);
    assert.match(php, /private static function buildMonotonePath\(/);
    assert.match(php, /<path class="oyiso-view-sparkline__line"/);
    assert.match(php, /<path class="oyiso-view-sparkline__area"/);
    assert.doesNotMatch(php, /oyiso-view-sparkline__dot/);
    assert.doesNotMatch(php, /\.oyiso-view-tooltip::after/);
    assert.match(php, /--oyiso-point-y:/);
    assert.match(php, /tabindex="0"/);
});
