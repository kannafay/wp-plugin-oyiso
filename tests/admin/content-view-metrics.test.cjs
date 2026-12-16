const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { JSDOM } = require('jsdom');

const rootDir = path.resolve(__dirname, '..', '..');
const pollingScriptPath = path.join(rootDir, 'src', 'code-analytics', 'content-view-metrics', 'assets', 'js', 'admin-polling.js');
const sparklineScriptPath = path.join(rootDir, 'src', 'code-analytics', 'content-view-metrics', 'assets', 'js', 'admin-sparkline.js');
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

test('admin-sparkline glides one shared body-level tooltip and chart indicator across points without flicker', t => {
    const html = `
        <span class="oyiso-view-metrics" data-oyiso-view-metrics data-post-id="22" data-metrics-hash="h22">
            <span class="oyiso-view-chart">
                <span class="oyiso-view-cursor" aria-hidden="true"></span>
                <span class="oyiso-view-dot" aria-hidden="true"></span>
                <span class="oyiso-view-tooltip-point" tabindex="0" data-date="2026-12-13" data-count="12" data-x="50" data-y="65"></span>
                <span class="oyiso-view-tooltip-point" tabindex="0" data-date="2026-12-14" data-count="62" data-x="66" data-y="14"></span>
            </span>
        </span>
    `;
    const dom = new JSDOM(`<!doctype html><html><body>${html}</body></html>`, {
        url: 'http://vape.local/wp-admin/edit.php',
        runScripts: 'outside-only',
        pretendToBeVisual: true,
    });
    const { window } = dom;
    t.after(() => window.close());
    window.innerWidth = 1280;
    window.innerHeight = 800;

    const chart = window.document.querySelector('.oyiso-view-chart');
    const points = window.document.querySelectorAll('.oyiso-view-tooltip-point');
    chart.getBoundingClientRect = () => ({ left: 1000, top: 200, right: 1096, bottom: 228, width: 96, height: 28 });
    points[0].getBoundingClientRect = () => ({ left: 1040, top: 200, right: 1056, bottom: 228, width: 16, height: 28 });
    points[1].getBoundingClientRect = () => ({ left: 1056, top: 200, right: 1072, bottom: 228, width: 16, height: 28 });

    const timers = [];
    window.setTimeout = (fn, delay) => {
        const entry = { id: timers.length + 1, fn, delay, cleared: false };
        timers.push(entry);
        return entry.id;
    };
    window.clearTimeout = id => {
        const entry = timers.find(item => item.id === id);
        if (entry) entry.cleared = true;
    };
    window.requestAnimationFrame = fn => { fn(); return 1; };

    const code = fs.readFileSync(sparklineScriptPath, 'utf8');
    vm.runInContext(code, dom.getInternalVMContext(), { filename: sparklineScriptPath });

    // Hover point 0: creates single body-level tooltip and activates chart indicator
    points[0].dispatchEvent(new window.MouseEvent('pointerover', { bubbles: true }));
    const tip = window.document.getElementById('oyiso-view-tooltip');
    assert.ok(tip, 'creates shared body-level tooltip');
    assert.equal(tip.classList.contains('is-visible'), true);
    assert.equal(tip.querySelector('.oyiso-view-tooltip__date').textContent, '2026-12-13');
    assert.equal(tip.querySelector('.oyiso-view-tooltip__value').textContent, '12');
    assert.equal(chart.classList.contains('is-active'), true);
    assert.equal(chart.style.getPropertyValue('--oyiso-cursor-x'), '50%');
    assert.equal(chart.style.getPropertyValue('--oyiso-cursor-y'), '65%');

    // Glide directly to point 1: stays visible (no flicker), cross-fades text, glides cursor
    points[0].dispatchEvent(new window.MouseEvent('pointerout', { bubbles: true, relatedTarget: points[1] }));
    assert.equal(tip.classList.contains('is-visible'), true);
    points[1].dispatchEvent(new window.MouseEvent('pointerover', { bubbles: true }));
    assert.equal(tip.classList.contains('is-visible'), true);
    assert.equal(tip.querySelectorAll('.oyiso-view-tooltip__inner.is-leaving').length, 1);
    const activeNodes = [...tip.querySelectorAll('.oyiso-view-tooltip__inner:not(.is-leaving)')];
    assert.equal(activeNodes.length, 1);
    assert.equal(activeNodes[0].querySelector('.oyiso-view-tooltip__date').textContent, '2026-12-14');
    assert.equal(activeNodes[0].querySelector('.oyiso-view-tooltip__value').textContent, '62');
    assert.equal(chart.style.getPropertyValue('--oyiso-cursor-x'), '66%');
    assert.equal(chart.style.getPropertyValue('--oyiso-cursor-y'), '14%');

    // Leaving chart schedules 90ms hide debounce then clears both tooltip and indicator
    points[1].dispatchEvent(new window.MouseEvent('pointerout', { bubbles: true, relatedTarget: window.document.body }));
    assert.equal(tip.classList.contains('is-visible'), true);
    const hideTimer = timers.find(item => !item.cleared && item.delay === 90);
    assert.ok(hideTimer, 'schedules 90ms hide timer');
    hideTimer.fn();
    assert.equal(tip.classList.contains('is-visible'), false);
    assert.equal(chart.classList.contains('is-active'), false);
});

test('admin-sparkline clamps right-edge tooltip against documentElement.clientWidth (excluding scrollbar)', t => {
    const html = `
        <span class="oyiso-view-metrics" data-oyiso-view-metrics data-post-id="33" data-metrics-hash="h33">
            <span class="oyiso-view-chart">
                <span class="oyiso-view-cursor" aria-hidden="true"></span>
                <span class="oyiso-view-dot" aria-hidden="true"></span>
                <span class="oyiso-view-tooltip-point" tabindex="0" data-date="2026-12-17" data-count="0" data-x="96" data-y="86"></span>
            </span>
        </span>
    `;
    const dom = new JSDOM(`<!doctype html><html><body>${html}</body></html>`, {
        url: 'http://vape.local/wp-admin/edit.php',
        runScripts: 'outside-only',
        pretendToBeVisual: true,
    });
    const { window } = dom;
    t.after(() => window.close());

    // Simulate classic Windows vertical scrollbar (17px narrower clientWidth than innerWidth)
    window.innerWidth = 1280;
    window.innerHeight = 800;
    Object.defineProperty(window.document.documentElement, 'clientWidth', { configurable: true, get: () => 1263 });
    Object.defineProperty(window.document.documentElement, 'clientHeight', { configurable: true, get: () => 800 });

    const chart = window.document.querySelector('.oyiso-view-chart');
    const point = window.document.querySelector('.oyiso-view-tooltip-point');
    chart.getBoundingClientRect = () => ({ left: 1140, top: 200, right: 1236, bottom: 228, width: 96, height: 28 });
    point.getBoundingClientRect = () => ({ left: 1226, top: 200, right: 1242, bottom: 228, width: 16, height: 28 });

    const code = fs.readFileSync(sparklineScriptPath, 'utf8');
    vm.runInContext(code, dom.getInternalVMContext(), { filename: sparklineScriptPath });

    // Pre-create sizer with deterministic measured box
    const sizer = window.document.createElement('div');
    sizer.id = 'oyiso-view-tooltip-sizer';
    sizer.className = 'oyiso-view-tooltip-sizer';
    sizer.getBoundingClientRect = () => ({ left: -9999, top: -9999, right: -9895, bottom: -9975, width: 104, height: 24 });
    window.document.body.appendChild(sizer);

    point.dispatchEvent(new window.MouseEvent('pointerover', { bubbles: true }));
    const tip = window.document.getElementById('oyiso-view-tooltip');
    assert.ok(tip);
    const tipX = parseFloat(tip.style.getPropertyValue('--oyiso-tip-x'));
    const tipW = parseFloat(tip.style.width);
    assert.equal(tipW, 105);
    assert.ok(tipX + tipW <= 1263 - 12, `expected tooltip right edge (${tipX + tipW}) <= ${1263 - 12}`);
});

test('admin-sparkline clamps tooltip inside wp-list-table left and right borders with 2px inset', t => {
    const html = `
        <table class="wp-list-table" style="border-left: 1px solid #c3c4c7; border-right: 1px solid #c3c4c7;">
            <tbody>
                <tr>
                    <td>
                        <span class="oyiso-view-metrics" data-oyiso-view-metrics data-post-id="44" data-metrics-hash="h44">
                            <span class="oyiso-view-chart">
                                <span class="oyiso-view-cursor" aria-hidden="true"></span>
                                <span class="oyiso-view-dot" aria-hidden="true"></span>
                                <span class="oyiso-view-tooltip-point" tabindex="0" data-date="2026-12-11" data-count="12" data-x="4" data-y="50"></span>
                                <span class="oyiso-view-tooltip-point" tabindex="0" data-date="2026-12-17" data-count="0" data-x="96" data-y="86"></span>
                            </span>
                        </span>
                    </td>
                </tr>
            </tbody>
        </table>
    `;
    const dom = new JSDOM(`<!doctype html><html><body>${html}</body></html>`, {
        url: 'http://vape.local/wp-admin/edit.php',
        runScripts: 'outside-only',
        pretendToBeVisual: true,
    });
    const { window } = dom;
    t.after(() => window.close());

    window.innerWidth = 1280;
    window.innerHeight = 800;
    Object.defineProperty(window.document.documentElement, 'clientWidth', { configurable: true, get: () => 1265 });
    Object.defineProperty(window.document.documentElement, 'clientHeight', { configurable: true, get: () => 800 });

    const table = window.document.querySelector('table.wp-list-table');
    const chart = window.document.querySelector('.oyiso-view-chart');
    const points = window.document.querySelectorAll('.oyiso-view-tooltip-point');
    table.getBoundingClientRect = () => ({ left: 180, top: 120, right: 1245, bottom: 700, width: 1065, height: 580 });
    chart.getBoundingClientRect = () => ({ left: 1135, top: 200, right: 1231, bottom: 228, width: 96, height: 28 });
    // Leftmost point near left table border
    points[0].getBoundingClientRect = () => ({ left: 182, top: 200, right: 198, bottom: 228, width: 16, height: 28 });
    // Rightmost point near right table border
    points[1].getBoundingClientRect = () => ({ left: 1221, top: 200, right: 1237, bottom: 228, width: 16, height: 28 });

    const code = fs.readFileSync(sparklineScriptPath, 'utf8');
    vm.runInContext(code, dom.getInternalVMContext(), { filename: sparklineScriptPath });

    const sizer = window.document.createElement('div');
    sizer.id = 'oyiso-view-tooltip-sizer';
    sizer.className = 'oyiso-view-tooltip-sizer';
    sizer.getBoundingClientRect = () => ({ left: -9999, top: -9999, right: -9900, bottom: -9975, width: 99, height: 24 });
    window.document.body.appendChild(sizer);

    // Right edge: table right (1245) - 1px border - 2px inset = 1242
    points[1].dispatchEvent(new window.MouseEvent('pointerover', { bubbles: true }));
    const tip = window.document.getElementById('oyiso-view-tooltip');
    const rightX = parseFloat(tip.style.getPropertyValue('--oyiso-tip-x'));
    const tipW = parseFloat(tip.style.width);
    assert.equal(tipW, 100);
    assert.equal(rightX + tipW, 1242);

    // Left edge: table left (180) + 1px border + 2px inset = 183
    points[0].dispatchEvent(new window.MouseEvent('pointerover', { bubbles: true }));
    const leftX = parseFloat(tip.style.getPropertyValue('--oyiso-tip-x'));
    assert.equal(leftX, 183);
});

test('content-view-metrics PHP config wires tab icons, cascading switches, smooth shadcn 96x28 area sparkline and gliding tooltip', () => {
    const php = fs.readFileSync(modulePhpPath, 'utf8');

    assert.match(php, /'icon'\s*=>\s*'fas fa-thumbtack'/);
    assert.match(php, /'icon'\s*=>\s*'fas fa-box'/);
    assert.match(php, /'icon'\s*=>\s*'fas fa-file'/);

    for (const type of ['post', 'product', 'page']) {
        assert.match(php, new RegExp(`'nest'\\s*=>\\s*false,[\\s\\S]{0,120}'dependency'\\s*=>\\s*\\['oyiso_content_view_metrics_${type}_enabled',\\s*'==',\\s*true\\]`));
        assert.match(php, new RegExp(`'nest'\\s*=>\\s*false,[\\s\\S]{0,240}\\['oyiso_content_view_metrics_${type}_show_column',\\s*'==',\\s*true\\]`));
    }

    assert.match(php, /private static function getVisibleColumnPostTypes\(\): array/);
    assert.match(php, /assets\/js\/admin-sparkline\.js/);
    assert.match(php, /viewBox="0 0 96 28"/);
    assert.match(php, /private static function buildMonotonePath\(/);
    assert.match(php, /<path class="oyiso-view-sparkline__line"/);
    assert.match(php, /<path class="oyiso-view-sparkline__area"/);
    assert.match(php, /<span class="oyiso-view-cursor"/);
    assert.match(php, /<span class="oyiso-view-dot"/);
    assert.doesNotMatch(php, /oyiso-view-sparkline__dot/);
    assert.doesNotMatch(php, /\.oyiso-view-tooltip::after/);
    assert.match(php, /data-date="/);
    assert.match(php, /tabindex="0"/);
});
