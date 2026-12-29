const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { JSDOM } = require('jsdom');

const repo = path.resolve(__dirname, '../..');
const wpRoot = process.env.OYISO_WORDPRESS_ROOT || path.resolve(repo, '../../..');
const settingsScript = fs.readFileSync(path.join(repo, 'src/admin/assets/settings-view.js'), 'utf8');
const reactScripts = ['vendor/react.min.js', 'vendor/react-dom.min.js', 'vendor/react-jsx-runtime.min.js', 'escape-html.min.js', 'element.min.js']
    .map(file => {
        const source = fs.readFileSync(path.join(wpRoot, 'wp-includes/js/dist', file), 'utf8');
        return file === 'vendor/react-jsx-runtime.min.js' ? source + '\nwindow.ReactJSXRuntime = ReactJSXRuntime;' : source;
    });

const settle = async (ms = 20) => {
    for (let i = 0; i < 4; i++) await new Promise(resolve => setImmediate(resolve));
    await new Promise(resolve => setTimeout(resolve, ms));
    for (let i = 0; i < 4; i++) await new Promise(resolve => setImmediate(resolve));
};

function createFixture(t, { initialContentHeight = 220, innerHeight = 860, extraMenu = [], extraFields = [], extraTabs = [], extraHtml = '', extraSections = '', extraSchema = {}, workspaceScroll = false, initialStorage = {} } = {}) {
    const schema = {
        version: '2.0.0',
        menu: [{
            id: 'shop',
            title: '商城',
            pages: [
                { id: 'shop/checkout-shipping', title: '结账与配送' },
                { id: 'shop/order-notifications', title: '订单通知' },
            ],
        }, ...extraMenu],
        fields: [
            {
                key: 'oyiso-setting-1',
                id: 'oyiso_wc_shipping_maintenance_rules',
                name: 'oyiso[oyiso_wc_shipping_maintenance_rules]',
                type: 'group',
                title: '运输方式维护',
                button_title: '新增维护规则',
                accordion_title_prefix: '维护规则',
                value: [{ method: 'flat_rate:4', enabled: true, mode: 'hide', message: 'Maintenance' }],
                fields: [
                    {
                        id: 'method',
                        type: 'cascader',
                        title: '运输方式',
                        placeholder: '选择配送区域 / 运输方式',
                        options: [
                            {
                                value: 'zone:1',
                                label: 'PL',
                                children: [
                                    { value: 'flat_rate:4', label: 'DPD', meta: 'flat_rate:4' },
                                    { value: 'inpost_paczkomaty:6', label: 'InPost', meta: 'inpost_paczkomaty:6' },
                                ],
                            },
                            {
                                value: 'zone:2',
                                label: 'DE',
                                children: [
                                    { value: 'flat_rate:9', label: 'DHL', meta: 'flat_rate:9' },
                                ],
                            },
                        ],
                    },
                    { id: 'enabled', type: 'switcher', title: '进入维护', label: '关闭后恢复', default: true },
                    { id: 'mode', type: 'button_set', title: '维护时展示', options: { hide: '隐藏', disabled: '置灰' }, default: 'hide' },
                    { id: 'message', type: 'textarea', title: '客户提示', default: 'Maintenance', dependency: ['mode', '==', 'disabled'] },
                ],
            },
            {
                key: 'oyiso-setting-2',
                id: 'oyiso_wc_checkout_maintenance_enabled',
                name: 'oyiso[oyiso_wc_checkout_maintenance_enabled]',
                type: 'switcher',
                title: '启用下单维护',
                value: false,
                default: false,
            },
            {
                key: 'oyiso-setting-3',
                id: 'woo_order_shipped_channel',
                name: 'oyiso[woo_order_shipped_channel]',
                type: 'radio',
                title: '触发方式',
                value: 'status',
                default: 'status',
                options: {
                    status: { label: '官方（状态变更）', desc: '订单状态变为指定状态时触发，仅一次' },
                    ast: { label: 'AST（物流追踪）', desc: '每次添加追踪号时触发，支持多次发货' },
                },
            },
            ...extraFields,
        ],
        tabs: [...extraTabs],
        overview: {},
        ...extraSchema,
    };

    const html = `<!doctype html><html><body>
        <div id="wpadminbar"></div>
        <div id="adminmenuwrap"></div>
        <div class="oyiso-settings">
            <form id="oyiso-settings-form">
                <div class="oyiso-settings-layout">
                    <div id="oyiso-settings-nav"></div>
                    <div class="oyiso-settings-workspace">
                        <div id="oyiso-settings-app"></div>
                        ${workspaceScroll ? '<div class="oyiso-settings-scroll"><div class="oyiso-settings-scroll-viewport">' : ''}
                        <div class="oyiso-settings-content">
                            <section class="oyiso-settings-section" data-section-id="shop/checkout-shipping">
                                <div class="oyiso-settings-block">
                                    <div class="oyiso-setting" data-setting-id="oyiso_wc_shipping_maintenance_rules">
                                        <div class="oyiso-setting-body">
                                            <div data-setting-control="oyiso-setting-1"></div>
                                        </div>
                                    </div>
                                    <div class="oyiso-setting oyiso-setting-has-config" data-setting-id="oyiso_wc_checkout_maintenance_enabled">
                                        <div class="oyiso-setting-config-head">
                                            <div class="oyiso-setting-title"><span class="oyiso-setting-label">启用下单维护</span></div>
                                            <div class="oyiso-setting-body">
                                                <div class="oyiso-setting-switch-row">
                                                    <div data-setting-control="oyiso-setting-2"></div>
                                                    <div class="oyiso-setting-config-trigger-slot" data-setting-collapsible-trigger="oyiso-setting-10"></div>
                                                </div>
                                            </div>
                                        </div>
                                        <div class="oyiso-setting-config-body">
                                            <div class="oyiso-setting-attached-config" data-setting-id="oyiso_wc_checkout_maintenance_options">
                                                <div class="oyiso-setting-body">
                                                    <div data-setting-collapsible="oyiso-setting-10" data-collapsible-label="配置" data-collapsible-attached="1"></div>
                                                    <div data-setting-collapsible-body="oyiso-setting-10">
                                                        <div class="oyiso-setting">下单维护配置内容</div>
                                                    </div>
                                                </div>
                                            </div>
                                        </div>
                                    </div>
                                    <div class="oyiso-setting oyiso-setting-radio" data-setting-id="woo_order_shipped_channel">
                                        <div class="oyiso-setting-title"><span id="oyiso-setting-3-label" class="oyiso-setting-label">触发方式</span></div>
                                        <div class="oyiso-setting-body">
                                            <div data-setting-control="oyiso-setting-3"></div>
                                        </div>
                                    </div>
                                    ${extraHtml}
                                </div>
                            </section>
                            <section class="oyiso-settings-section" data-section-id="shop/order-notifications" hidden>
                                <div class="oyiso-settings-block">订单通知内容</div>
                            </section>
                            ${extraSections}
                        </div>
                        ${workspaceScroll ? '</div></div>' : ''}
                    </div>
                </div>
            </form>
        </div>
        <script id="oyiso-settings-schema" type="application/json">${JSON.stringify(schema).replace(/</g, '\\u003c')}</script>
    </body></html>`;

    const dom = new JSDOM(html, {
        url: 'http://vape.local/wp-admin/admin.php?page=oyiso#tab=shop/checkout-shipping',
        runScripts: 'outside-only',
        pretendToBeVisual: true,
    });
    const { window } = dom;
    t.after(() => window.close());

    let contentHeight = initialContentHeight;
    let scrollY = 0;
    const scrollCalls = [];
    const pinCalls = [];
    const resizeCalls = [];
    const roCallbacks = [];

    Object.defineProperty(window, 'innerHeight', { configurable: true, value: innerHeight });
    Object.defineProperty(window, 'scrollY', { configurable: true, get: () => scrollY });
    window.scrollTo = options => {
        scrollCalls.push(options);
        if (options && typeof options.top === 'number') scrollY = options.top;
    };
    window.matchMedia = () => ({ matches: false, addEventListener() {}, removeEventListener() {} });
    window.oyisoSettings = { endpoint: '/wp-admin/admin-ajax.php', action: 'oyiso_save', nonce: 'test' };
    window.jQuery = () => ({
        trigger(name) {
            if (name === 'wp-pin-menu') pinCalls.push(Date.now());
        },
    });
    window.ResizeObserver = class ResizeObserver {
        constructor(callback) {
            this.callback = callback;
            this.targets = new Set();
            roCallbacks.push(this);
        }
        observe(el) { this.targets.add(el); }
        unobserve(el) { this.targets.delete(el); }
        disconnect() { this.targets.clear(); }
    };

    const wpAdminBar = window.document.getElementById('wpadminbar');
    const adminMenu = window.document.getElementById('adminmenuwrap');
    const content = window.document.querySelector('.oyiso-settings-content');
    Object.defineProperty(wpAdminBar, 'offsetHeight', { configurable: true, get: () => 32 });
    Object.defineProperty(adminMenu, 'offsetHeight', { configurable: true, get: () => 960 });
    Object.defineProperty(content, 'offsetHeight', { configurable: true, get: () => contentHeight });

    window.addEventListener('resize', () => resizeCalls.push(Date.now()));

    for (const [k, v] of Object.entries(initialStorage)) {
        window.localStorage.setItem(k, String(v));
    }

    for (const source of reactScripts) window.eval(source);
    window.eval(settingsScript);

    return {
        window,
        document: window.document,
        content,
        setContentHeight(next) {
            contentHeight = next;
            for (const ro of roCallbacks) {
                if (ro.targets.has(content)) {
                    ro.callback([{ target: content }]);
                }
            }
        },
        triggerResizeAll() {
            for (const ro of roCallbacks) {
                if (ro.targets.size) {
                    ro.callback([...ro.targets].map(target => ({ target })));
                }
            }
        },
        setScrollY(next) { scrollY = next; },
        getScrollY: () => scrollY,
        scrollCalls,
        pinCalls,
        resizeCalls,
    };
}

test('GroupField uses live grid-row 0fr->1fr enter/exit without hardcoded pixel height and hides conditional rows immediately', async t => {
    const f = createFixture(t);
    await settle();

    let hardcodedHeightAnimCalls = 0;
    f.window.HTMLElement.prototype.animate = function (keyframes) {
        if (Array.isArray(keyframes) && keyframes.some(frame => frame && 'height' in frame)) {
            hardcodedHeightAnimCalls++;
        }
        return {
            cancel() {},
            addEventListener() {},
        };
    };

    const rafQueue = [];
    f.window.requestAnimationFrame = cb => {
        rafQueue.push(cb);
        return rafQueue.length;
    };

    const addBtn = f.document.querySelector('.oyiso-setting-add');
    assert.ok(addBtn, 'add button should exist');
    addBtn.click();
    await new Promise(resolve => setImmediate(resolve));

    const slots = f.document.querySelectorAll('.oyiso-setting-group-slot');
    assert.equal(slots.length, 2);
    const addedSlot = slots[1];
    assert.equal(addedSlot.getAttribute('data-motion'), 'enter', 'newly added slot starts in 0fr enter state');
    assert.equal(hardcodedHeightAnimCalls, 0, 'enter animation must not hardcode pixel height via WAAPI');

    const secondMessageRow = addedSlot.querySelector('[data-setting-when]');
    assert.ok(secondMessageRow.classList.contains('oyiso-setting-dependent-hidden'), 'conditional row on newly added item must be hidden before transition starts');

    // Flushing animation frame releases data-motion so CSS transitions 0fr -> 1fr smoothly.
    assert.ok(rafQueue.length > 0, 'enter animation should schedule requestAnimationFrame');
    while (rafQueue.length) rafQueue.shift()(Date.now());
    await settle();
    assert.equal(addedSlot.getAttribute('data-motion'), null, 'enter state releases to natural 1fr on next frame');

    // Deleting transitions to exit (1fr -> 0fr) and removes on grid-template-rows transitionend.
    const deleteBtn = addedSlot.querySelector('button[aria-label="删除规则"]');
    deleteBtn.click();
    await settle(5);
    assert.equal(addedSlot.getAttribute('data-motion'), 'exit', 'deleting slot transitions to 0fr exit state');

    const endEv = new f.window.Event('transitionend', { bubbles: true });
    Object.defineProperty(endEv, 'propertyName', { value: 'grid-template-rows' });
    addedSlot.dispatchEvent(endEv);
    await settle();
    assert.equal(f.document.querySelectorAll('.oyiso-setting-group-slot').length, 1, 'slot is removed after grid-template-rows exit transition');
});

test('DependentDisclosure expand/collapse defers sticky viewport flips during height transition and prevents scroll jump', async t => {
    const f = createFixture(t, { initialContentHeight: 220, innerHeight: 860 });
    await settle();

    // Initially short page fits viewport -> sticky enabled.
    assert.equal(f.content.getAttribute('data-fits-viewport'), 'true');
    const pinCountBefore = f.pinCalls.length;
    const resizeCountBefore = f.resizeCalls.length;

    const trigger = f.document.querySelector('.oyiso-dependent-disclosure-trigger');
    const panel = f.document.querySelector('.oyiso-dependent-disclosure-panel');
    assert.ok(trigger && panel);

    // 1. Expand: click trigger while scrolled down slightly on sticky short page.
    f.setScrollY(140);
    trigger.click();
    await settle(15);

    // No spurious global resize event dispatched by DependentDisclosure.
    assert.equal(f.resizeCalls.length, resizeCountBefore, 'expand must not dispatch synthetic window resize');

    // Simulate height transition running and crossing viewport threshold mid-animation.
    const startEv = new f.window.Event('transitionstart', { bubbles: true });
    Object.defineProperty(startEv, 'propertyName', { value: 'height' });
    panel.dispatchEvent(startEv);

    f.setContentHeight(920);
    f.setContentHeight(1300);

    // Mid-transition: data-fits-viewport MUST NOT flip yet, and wp-pin-menu MUST NOT be spammed.
    assert.equal(f.content.getAttribute('data-fits-viewport'), 'true', 'must not toggle data-fits-viewport mid-expand');
    assert.equal(f.pinCalls.length, pinCountBefore, 'must not trigger wp-pin-menu mid-expand');

    // Finish expand height transition -> removes sticky and resets scrollY to keep content visually pinned.
    const endEv = new f.window.Event('transitionend', { bubbles: true });
    Object.defineProperty(endEv, 'propertyName', { value: 'height' });
    panel.dispatchEvent(endEv);
    await settle(40);

    assert.equal(f.content.getAttribute('data-fits-viewport'), null, 'expanded tall page should clear data-fits-viewport after transition');
    assert.equal(f.getScrollY(), 0, 'removing sticky while scrolled should reset scrollY to prevent upward jump');

    // 2. Collapse while scrolled down: must NOT snap sticky back on until scrollY returns to top.
    f.setScrollY(260);
    trigger.click();
    await settle(15);

    const closeStart = new f.window.Event('transitionstart', { bubbles: true });
    Object.defineProperty(closeStart, 'propertyName', { value: 'height' });
    panel.dispatchEvent(closeStart);

    f.setContentHeight(600);
    f.setContentHeight(220);
    assert.equal(f.content.getAttribute('data-fits-viewport'), null, 'must not toggle data-fits-viewport mid-collapse');

    const closeEnd = new f.window.Event('transitionend', { bubbles: true });
    Object.defineProperty(closeEnd, 'propertyName', { value: 'height' });
    panel.dispatchEvent(closeEnd);
    await settle(40);

    assert.equal(f.content.getAttribute('data-fits-viewport'), null, 'must not enable sticky while scrollY > 1 after collapse');

    // Scrolling back to top engages sticky cleanly once scrolled back to top.
    f.setScrollY(0);
    f.window.dispatchEvent(new f.window.Event('scroll'));
    assert.equal(f.content.getAttribute('data-fits-viewport'), 'true', 'sticky re-engages cleanly once scrolled back to top');
});

test('short settings page pins content to top on refresh even when WP sidebar restored scrollY > 0', async t => {
    const f = createFixture(t, { initialScrollY: 280 });
    await settle();

    // Even if scrollY was restored > 0 by the tall WP left admin menu, a short content section must pin at top
    f.setScrollY(280);
    f.setContentHeight(220);
    f.window.dispatchEvent(new f.window.Event('pageshow'));
    assert.equal(f.content.getAttribute('data-fits-viewport'), 'true', 'short content must pin via data-fits-viewport when restored scrolled');
});

test('reset_page and reset_all restore defaults in place without reloading the page', async t => {
    const f = createFixture(t);
    await settle();

    let reloads = 0;
    try {
        Object.defineProperty(f.window.location, 'reload', {
            configurable: true,
            value: () => { reloads++; },
        });
    } catch { /* jsdom location may be non-configurable */ }

    const operations = [];
    f.window.fetch = async (url, init) => {
        const params = new URLSearchParams(String(init?.body || ''));
        const op = params.get('operation');
        operations.push(op);
        return {
            ok: true,
            status: 200,
            async json() {
                return {
                    success: true,
                    data: {
                        notice: '已恢复默认设置',
                        errors: {},
                        overview: {},
                        options: {
                            oyiso_wc_shipping_maintenance_rules: [],
                            oyiso_wc_checkout_maintenance_enabled: false,
                        },
                    },
                };
            },
        };
    };

    // Modify switcher + add a group rule so page has unsaved changes.
    const switchBtn = f.document.querySelector('[data-setting-id="oyiso_wc_checkout_maintenance_enabled"] .oyiso-switch');
    switchBtn.click();
    await settle();
    assert.equal(f.document.querySelector('[name="oyiso[oyiso_wc_checkout_maintenance_enabled]"]').value, '1');
    assert.ok(f.document.querySelector('.oyiso-settings-unsaved'), 'unsaved badge appears after editing');

    for (const [label, expectedOp] of [['恢复此页', 'reset_page'], ['恢复全部', 'reset_all']]) {
        if (expectedOp === 'reset_all') {
            switchBtn.click();
            await settle();
            assert.equal(f.document.querySelector('[name="oyiso[oyiso_wc_checkout_maintenance_enabled]"]').value, '1');
        }
        const moreBtn = f.document.querySelector('.oyiso-settings-more');
        moreBtn.click();
        await settle();
        const menuItem = [...f.document.querySelectorAll('.oyiso-settings-popup-item')].find(el => el.textContent.includes(label));
        assert.ok(menuItem, `${label} menu item should exist`);
        menuItem.click();
        await settle();

        const confirmBtn = f.document.querySelector('.oyiso-settings-dialog-confirm');
        assert.ok(confirmBtn, 'reset confirmation dialog should open');
        confirmBtn.click();
        await settle(40);

        assert.equal(operations[operations.length - 1], expectedOp);
        assert.equal(reloads, 0, `${expectedOp} must not trigger location.reload()`);
        assert.equal(f.document.querySelector('[name="oyiso[oyiso_wc_checkout_maintenance_enabled]"]').value, '0', `${expectedOp} restores switcher value in place`);
        assert.equal(f.document.querySelectorAll('.oyiso-setting-group-slot').length, 0, `${expectedOp} restores group rows in place`);
        assert.equal(f.document.querySelector('.oyiso-settings-unsaved'), null, `${expectedOp} clears unsaved badge`);
    }
});

test('cascader displays saved zone/method path and updates value across zones', async t => {
    const f = createFixture(t);
    await settle();

    const trigger = f.document.querySelector('.oyiso-cascader-trigger');
    assert.ok(trigger, 'cascader trigger should render');
    assert.match(trigger.textContent, /PL.*\/.*DPD.*\(flat_rate:4\)/);

    const hidden = f.document.querySelector('input[type="hidden"][name="oyiso[oyiso_wc_shipping_maintenance_rules][0][method]"]');
    assert.equal(hidden.value, 'flat_rate:4');

    trigger.click();
    await settle();

    const parentOptions = [...f.document.querySelectorAll('.oyiso-cascader-col-parent .oyiso-cascader-option')];
    assert.equal(parentOptions.length, 2);
    assert.equal(parentOptions[0].dataset.active, 'true');
    assert.equal(parentOptions[0].dataset.selected, 'true');

    // Switch to DE zone on the left column, then pick DHL on the right column.
    parentOptions[1].click();
    await settle();

    const childOptions = [...f.document.querySelectorAll('.oyiso-cascader-col-child .oyiso-cascader-option')];
    assert.equal(childOptions.length, 1);
    assert.match(childOptions[0].textContent, /DHL/);
    childOptions[0].click();
    await settle();

    assert.equal(hidden.value, 'flat_rate:9');
    assert.match(trigger.textContent, /DE.*\/.*DHL.*\(flat_rate:9\)/);
    assert.ok(f.document.querySelector('.oyiso-settings-unsaved'), 'selecting a cascader option marks form unsaved');
});

test('menu page transition cross-slides simultaneously on segmented easing curve with directional motion', async t => {
    const f = createFixture(t, { workspaceScroll: true });
    await settle();

    const viewport = f.document.querySelector('.oyiso-settings-scroll-viewport');
    Object.defineProperty(viewport, 'clientHeight', { configurable: true, value: 760 });
    viewport.scrollTop = 180;

    const animations = [];
    const sections = [...f.document.querySelectorAll('[data-section-id]')];
    for (const section of sections) {
        section.animate = (keyframes, options) => {
            const listeners = new Map();
            const anim = {
                keyframes,
                options,
                sectionId: section.dataset.sectionId,
                addEventListener(type, fn) {
                    if (!listeners.has(type)) listeners.set(type, []);
                    listeners.get(type).push(fn);
                },
                finish() {
                    for (const fn of listeners.get('finish') || []) fn();
                },
                cancel() {
                    for (const fn of listeners.get('cancel') || []) fn();
                },
            };
            animations.push(anim);
            return anim;
        };
    }

    const firstSection = f.document.querySelector('[data-section-id="shop/checkout-shipping"]');
    const secondSection = f.document.querySelector('[data-section-id="shop/order-notifications"]');
    f.content.getBoundingClientRect = () => ({ left: 260, top: 0, width: 1512, height: 760, right: 1772, bottom: 760 });
    firstSection.getBoundingClientRect = () => ({ left: 416, top: 28, width: 1200, height: 420, right: 1616, bottom: 448 });
    const downLink = f.document.querySelector('a[data-tab-id="shop/order-notifications"]');
    const upLink = f.document.querySelector('a[data-tab-id="shop/checkout-shipping"]');
    assert.ok(downLink && upLink, 'sidebar links should render');

    // Move down in menu (index 0 -> 1): both exit (-12px) and enter (+12px -> 0) launch immediately in lockstep.
    downLink.click();
    await settle();
    assert.equal(animations.length, 2, 'exit and enter animations should start simultaneously');
    assert.equal(animations[0].sectionId, 'shop/checkout-shipping');
    assert.equal(animations[0].keyframes[1].transform, 'translate3d(0, -12px, 0)');
    assert.equal(animations[0].options.duration, 200);
    assert.equal(animations[0].options.easing, 'cubic-bezier(0.32, 0.72, 0, 1)');
    assert.equal(animations[1].sectionId, 'shop/order-notifications');
    assert.equal(animations[1].keyframes[0].transform, 'translate3d(0, 12px, 0)');
    assert.equal(animations[1].options.duration, 260);
    assert.equal(animations[1].options.easing, 'cubic-bezier(0.32, 0.72, 0, 1)');

    assert.equal(firstSection.hidden, false, 'outgoing section stays visible while fading out');
    assert.equal(secondSection.hidden, false, 'incoming section becomes visible immediately');
    assert.equal(firstSection.style.position, 'absolute');
    assert.equal(firstSection.style.top, '-180px', 'outgoing section preserves visual scroll offset');
    assert.equal(firstSection.style.left, '156px', 'outgoing centered section pins exact left offset without jumping');
    assert.equal(firstSection.style.width, '1200px', 'outgoing section pins exact width without +padding overflow');
    assert.equal(firstSection.style.pointerEvents, 'none');
    assert.equal(viewport.scrollTop, 0, 'incoming section resets scroll immediately');
    assert.equal(f.content.style.minHeight, '760px');
    assert.equal(f.content.style.overflow, 'clip');

    animations[0].finish();
    animations[1].finish();
    await settle();
    assert.equal(firstSection.hidden, true, 'outgoing section hides once exit completes');
    assert.equal(firstSection.style.position, '');
    assert.equal(firstSection.style.top, '');
    assert.equal(firstSection.style.left, '');
    assert.equal(firstSection.style.width, '');
    assert.equal(f.content.style.minHeight, '');
    assert.equal(f.content.style.overflow, '');

    // Move up in menu (index 1 -> 0): exit downward (+12px), enter from above (-12px -> 0) simultaneously.
    animations.length = 0;
    upLink.click();
    await settle();
    assert.equal(animations.length, 2);
    assert.equal(animations[0].sectionId, 'shop/order-notifications');
    assert.equal(animations[0].keyframes[1].transform, 'translate3d(0, 12px, 0)');
    assert.equal(animations[1].sectionId, 'shop/checkout-shipping');
    assert.equal(animations[1].keyframes[0].transform, 'translate3d(0, -12px, 0)');
    animations[0].finish();
    animations[1].finish();
    await settle();
    assert.equal(secondSection.hidden, true);
    assert.equal(firstSection.hidden, false);
});

test('unsaved badge opens pending changes list and supports reverting a single setting', async t => {
    const f = createFixture(t);
    await settle();

    // Edit 1: toggle switcher on
    const switchBtn = f.document.querySelector('[data-setting-id="oyiso_wc_checkout_maintenance_enabled"] .oyiso-switch');
    switchBtn.click();
    await settle();

    // Edit 2: change shipping maintenance cascader method from flat_rate:4 to flat_rate:9
    const cascaderTrigger = f.document.querySelector('.oyiso-cascader-trigger');
    cascaderTrigger.click();
    await settle();
    const zoneButtons = [...f.document.querySelectorAll('.oyiso-cascader-col-parent .oyiso-cascader-option')];
    zoneButtons[1].click();
    await settle();
    f.document.querySelector('.oyiso-cascader-col-child .oyiso-cascader-option').click();
    await settle();

    const unsavedTrigger = f.document.querySelector('.oyiso-settings-unsaved-trigger');
    assert.ok(unsavedTrigger, 'clickable unsaved badge should appear');
    assert.equal(unsavedTrigger.querySelector('.oyiso-unsaved-count')?.textContent, '2');

    unsavedTrigger.click();
    await settle();

    const items = [...f.document.querySelectorAll('.oyiso-unsaved-item')];
    assert.equal(items.length, 2);
    const titles = items.map(el => el.querySelector('.oyiso-unsaved-item-title')?.textContent);
    assert.deepEqual(titles, ['运输方式维护', '启用下单维护']);
    assert.equal(items[1].querySelector('.oyiso-unsaved-item-summary')?.textContent, '关 → 开');

    // Revert ONLY 启用下单维护
    items[1].querySelector('.oyiso-unsaved-item-revert').click();
    await settle();

    assert.equal(f.document.querySelector('[name="oyiso[oyiso_wc_checkout_maintenance_enabled]"]').value, '0', 'reverted switcher returns to baseline');
    assert.equal(
        f.document.querySelector('input[type="hidden"][name="oyiso[oyiso_wc_shipping_maintenance_rules][0][method]"]').value,
        'flat_rate:9',
        'other modified setting remains untouched'
    );
    assert.equal(f.document.querySelectorAll('.oyiso-unsaved-item').length, 1);
    assert.equal(f.document.querySelector('.oyiso-unsaved-count')?.textContent, '1');

    // Revert the remaining setting
    f.document.querySelector('.oyiso-unsaved-item-revert').click();
    await settle();

    assert.equal(
        f.document.querySelector('input[type="hidden"][name="oyiso[oyiso_wc_shipping_maintenance_rules][0][method]"]').value,
        'flat_rate:4',
        'remaining group setting reverts to baseline'
    );
    assert.equal(f.document.querySelector('.oyiso-settings-unsaved'), null, 'unsaved badge disappears once all items reverted');
});

test('radio options with descriptions render as shadcn radio cards and sync with unsaved diff', async t => {
    const f = createFixture(t);
    await settle();

    const cards = [...f.document.querySelectorAll('.oyiso-radio-card')];
    assert.equal(cards.length, 2);
    assert.equal(cards[0].dataset.checked, 'true');
    assert.equal(cards[0].querySelector('.oyiso-radio-card-title')?.textContent, '官方（状态变更）');
    assert.equal(cards[0].querySelector('.oyiso-radio-card-desc')?.textContent, '订单状态变为指定状态时触发，仅一次');

    cards[1].querySelector('.oyiso-choice-radio').click();
    await settle();

    assert.equal(cards[1].dataset.checked, 'true');
    const unsavedTrigger = f.document.querySelector('.oyiso-settings-unsaved-trigger');
    assert.ok(unsavedTrigger);
    unsavedTrigger.click();
    await settle();
    assert.equal(
        f.document.querySelector('.oyiso-unsaved-item-summary')?.textContent,
        '官方（状态变更） → AST（物流追踪）'
    );
});

test('expanded attached config marks main bar sticky and restores scroll when collapsed while stuck', async t => {
    const f = createFixture(t);
    await settle();

    const settingRow = f.document.querySelector('.oyiso-setting-has-config');
    const headEl = settingRow.querySelector('.oyiso-setting-config-head');
    const trigger = settingRow.querySelector('.oyiso-dependent-disclosure-trigger');
    const appHeader = f.document.getElementById('oyiso-settings-app');
    appHeader.getBoundingClientRect = () => ({ top: 32, bottom: 92, height: 60, left: 0, right: 900, width: 900 });

    let settingTop = 180;
    let headTop = 180;
    settingRow.getBoundingClientRect = () => ({ top: settingTop, bottom: settingTop + 800, height: 800, left: 0, right: 900, width: 900 });
    headEl.getBoundingClientRect = () => ({ top: headTop, bottom: headTop + 64, height: 64, left: 0, right: 900, width: 900 });

    trigger.click();
    await settle();
    assert.equal(settingRow.dataset.configOpen, 'true');
    assert.equal(headEl.dataset.stuck, undefined);

    // Simulate scrolling down so settingRow scrolls above header and headEl pins at stickyTop (92).
    f.setScrollY(400);
    settingTop = -120;
    headTop = 92;
    f.window.dispatchEvent(new f.window.Event('scroll'));
    await settle();
    assert.equal(headEl.dataset.stuck, 'true');

    // Collapsing while stuck clears attributes and scrolls back to setting top.
    trigger.click();
    await settle();
    assert.equal(settingRow.dataset.configOpen, undefined);
    assert.equal(headEl.dataset.stuck, undefined);
    assert.equal(f.getScrollY(), 188);
});

test('no-reload save syncs WordPress admin bar submenu visibility for product table and AI agent', async t => {
    const f = createFixture(t);
    await settle();

    const adminBar = f.document.getElementById('wpadminbar');
    adminBar.innerHTML = `
        <ul id="wp-admin-bar-oyiso-default">
            <li id="wp-admin-bar-oyiso-product-table"><a class="ab-item" href="/old-table">商品目录</a></li>
            <li id="wp-admin-bar-oyiso-check-update"><a class="ab-item" href="#check">检查更新</a></li>
            <li id="wp-admin-bar-oyiso-agent"><a class="ab-item" href="#agent">AI 助手</a></li>
        </ul>
    `;

    f.window.fetch = async () => ({
        ok: true,
        status: 200,
        async json() {
            return {
                success: true,
                data: {
                    notice: '设置已保存。',
                    errors: {},
                    overview: {
                        adminBar: {
                            productTable: { enabled: false, url: '' },
                            agentEnabled: false,
                        },
                    },
                },
            };
        },
    });

    f.document.querySelector('[data-setting-id="oyiso_wc_checkout_maintenance_enabled"] .oyiso-switch').click();
    await settle();
    f.document.querySelector('.oyiso-settings-save').click();
    await settle(40);

    assert.equal(f.document.getElementById('wp-admin-bar-oyiso-product-table').hidden, true);
    assert.equal(f.document.getElementById('wp-admin-bar-oyiso-agent').hidden, true);

    // Re-enabling updates URL and restores visibility without reload.
    f.window.fetch = async () => ({
        ok: true,
        status: 200,
        async json() {
            return {
                success: true,
                data: {
                    notice: '设置已保存。',
                    errors: {},
                    overview: {
                        adminBar: {
                            productTable: { enabled: true, url: 'http://vape.local/products-table/' },
                            agentEnabled: true,
                        },
                    },
                },
            };
        },
    });

    f.document.querySelector('[data-setting-id="oyiso_wc_checkout_maintenance_enabled"] .oyiso-switch').click();
    await settle();
    f.document.querySelector('.oyiso-settings-save').click();
    await settle(40);

    const ptItem = f.document.getElementById('wp-admin-bar-oyiso-product-table');
    assert.equal(ptItem.hidden, false);
    assert.equal(ptItem.querySelector('a').getAttribute('href'), 'http://vape.local/products-table/');
    assert.equal(f.document.getElementById('wp-admin-bar-oyiso-agent').hidden, false);
});

test('sidebar navigation allows multiple menu groups to stay expanded independently', async t => {
    const f = createFixture(t, {
        extraMenu: [{
            id: 'site',
            title: '站点维护',
            pages: [{ id: 'site/security', title: '安全防护' }],
        }],
    });
    await settle();

    const triggers = [...f.document.querySelectorAll('.oyiso-settings-category')];
    assert.equal(triggers.length, 2);
    assert.equal(triggers[0].getAttribute('aria-expanded'), 'true');
    assert.equal(triggers[1].getAttribute('aria-expanded'), 'false');

    triggers[1].click();
    await settle();
    assert.equal(triggers[0].getAttribute('aria-expanded'), 'true');
    assert.equal(triggers[1].getAttribute('aria-expanded'), 'true');

    triggers[0].click();
    await settle();
    assert.equal(triggers[0].getAttribute('aria-expanded'), 'false');
    assert.equal(triggers[1].getAttribute('aria-expanded'), 'true');
});

test('long single select renders searchable popover that filters options and updates hidden value', async t => {
    const options = {};
    for (let i = 1; i <= 12; i++) {
        options[`lang_${i}`] = i === 11 ? '简体中文 (zh-CN)' : `Language ${i}`;
    }
    const f = createFixture(t, {
        extraFields: [{
            key: 'oyiso-setting-99',
            id: 'agent_language',
            name: 'oyiso[agent_language]',
            type: 'select',
            title: '内容语言',
            value: 'lang_1',
            default: 'lang_1',
            options,
        }],
        extraHtml: `<div class="oyiso-setting" data-setting-id="agent_language">
            <div class="oyiso-setting-title"><span id="oyiso-setting-99-label" class="oyiso-setting-label">内容语言</span></div>
            <div class="oyiso-setting-body"><div data-setting-control="oyiso-setting-99"></div></div>
        </div>`,
    });
    await settle();

    const trigger = f.document.querySelector('[data-setting-id="agent_language"] .oyiso-settings-select');
    assert.ok(trigger);
    assert.equal(trigger.textContent.trim(), 'Language 1');

    trigger.click();
    await settle();

    const searchInput = f.document.querySelector('.oyiso-select-search-input');
    assert.ok(searchInput, 'long select should render a search input');
    assert.equal(f.document.querySelectorAll('[data-select-opt]').length, 12);

    const setter = Object.getOwnPropertyDescriptor(f.window.HTMLInputElement.prototype, 'value').set;
    setter.call(searchInput, '中文');
    searchInput.dispatchEvent(new f.window.Event('input', { bubbles: true }));
    await settle();

    const filtered = [...f.document.querySelectorAll('[data-select-opt]')];
    assert.equal(filtered.length, 1);
    assert.match(filtered[0].textContent, /简体中文/);

    filtered[0].click();
    await settle();

    assert.equal(f.document.querySelector('input[name="oyiso[agent_language]"]').value, 'lang_11');
    assert.match(trigger.textContent, /简体中文/);
});

test('dependent setting rows animate height and opacity smoothly when toggled', async t => {
    const f = createFixture(t, {
        extraHtml: `<div class="oyiso-setting oyiso-setting-dependent-hidden" data-setting-id="dep_row" data-setting-when='[["oyiso[oyiso_wc_checkout_maintenance_enabled]","==","1"]]'>
            <div class="oyiso-setting-title"><span class="oyiso-setting-label">依赖项</span></div>
            <div class="oyiso-setting-body">依赖内容</div>
        </div>`,
    });
    await settle();

    const depRow = f.document.querySelector('[data-setting-id="dep_row"]');
    assert.ok(depRow.classList.contains('oyiso-setting-dependent-hidden'));

    const calls = [];
    depRow.getBoundingClientRect = () => ({ height: 72, top: 0, bottom: 72, left: 0, right: 400, width: 400 });
    depRow.animate = (keyframes, opts) => {
        const listeners = new Map();
        const anim = {
            keyframes,
            opts,
            addEventListener(type, fn) { listeners.set(type, fn); },
            cancel() { listeners.get('cancel')?.(); },
            finish() { listeners.get('finish')?.(); },
        };
        calls.push(anim);
        return anim;
    };

    const toggle = f.document.querySelector('[data-setting-id="oyiso_wc_checkout_maintenance_enabled"] .oyiso-switch');
    toggle.click();
    await settle();

    assert.equal(depRow.classList.contains('oyiso-setting-dependent-hidden'), false);
    assert.equal(calls.length, 1);
    assert.equal(calls[0].keyframes[0].height, '0px');
    assert.equal(calls[0].keyframes[1].height, '72px');
    calls[0].finish();

    toggle.click();
    await settle();

    assert.equal(calls.length, 2);
    assert.equal(calls[1].keyframes[0].height, '72px');
    assert.equal(calls[1].keyframes[1].height, '0px');
    assert.equal(depRow.classList.contains('oyiso-setting-dependent-hidden'), false);
    calls[1].finish();
    assert.equal(depRow.classList.contains('oyiso-setting-dependent-hidden'), true);
});

test('workspace scroll viewport decouples content from window scrollY and handles sticky config-head independently', async t => {
    const f = createFixture(t, { workspaceScroll: true, initialContentHeight: 220, innerHeight: 860 });
    await settle();

    const viewport = f.document.querySelector('.oyiso-settings-scroll-viewport');
    assert.ok(viewport, 'workspace scroll viewport should exist');
    viewport.getBoundingClientRect = () => ({ top: 92, bottom: 860, height: 768, left: 260, right: 1200, width: 940 });
    viewport.scrollTo = options => {
        if (options && typeof options.top === 'number') viewport.scrollTop = options.top;
    };

    // Even when WP left sidebar scrolled window.scrollY > 0 and right content changes height,
    // data-fits-viewport is not toggled and window.scrollTo is never triggered.
    f.setScrollY(260);
    f.setContentHeight(980);
    await settle();
    assert.equal(f.content.getAttribute('data-fits-viewport'), null);
    assert.equal(f.scrollCalls.length, 0);
    assert.equal(f.getScrollY(), 260);

    // Sticky config-head tracks scroll on workspace viewport and restores viewport scrollTop on collapse.
    const settingRow = f.document.querySelector('.oyiso-setting-has-config');
    const headEl = settingRow.querySelector('.oyiso-setting-config-head');
    const trigger = settingRow.querySelector('.oyiso-dependent-disclosure-trigger');

    let settingTop = 180;
    let headTop = 180;
    settingRow.getBoundingClientRect = () => ({ top: settingTop, bottom: settingTop + 800, height: 800, left: 260, right: 1200, width: 940 });
    headEl.getBoundingClientRect = () => ({ top: headTop, bottom: headTop + 64, height: 64, left: 260, right: 1200, width: 940 });

    trigger.click();
    await settle();

    viewport.scrollTop = 300;
    settingTop = -120;
    headTop = 92;
    viewport.dispatchEvent(new f.window.Event('scroll'));
    await settle();
    assert.equal(headEl.dataset.stuck, 'true');

    // Continuing to scroll so settingRow bottom pushes headEl upward past stickyTop must KEEP data-stuck="true"
    // so the head never turns transparent over the body content underneath.
    settingTop = -620;
    headTop = 48;
    viewport.dispatchEvent(new f.window.Event('scroll'));
    await settle();
    assert.equal(headEl.dataset.stuck, 'true', 'head riding out at bottom of setting row must retain opaque stuck background');

    // Reset back to pinned state for collapse scroll-restore assertion.
    settingTop = -120;
    headTop = 92;
    viewport.dispatchEvent(new f.window.Event('scroll'));
    await settle();

    trigger.click();
    await settle();
    assert.equal(headEl.dataset.stuck, undefined);
    assert.equal(viewport.scrollTop, 88);
    assert.equal(f.getScrollY(), 260, 'collapsing stuck card in workspace viewport must not move window.scrollY');

    // Switching section resets workspace viewport scrollTop to 0 without touching window.scrollY.
    viewport.scrollTop = 240;
    const navBtn = f.document.querySelector('a[href="#tab=shop/order-notifications"]');
    assert.ok(navBtn);
    navBtn.click();
    await settle();
    assert.equal(viewport.scrollTop, 0);
    assert.equal(f.getScrollY(), 260);
});

test('value-bound tabbed_select reuses SettingTabs for switching panels, dirty diff, and in-place revert', async t => {
    const f = createFixture(t, {
        extraFields: [
            {
                key: 'oyiso-setting-tabmode',
                id: 'accent_text_mode',
                name: 'oyiso[accent_text_mode]',
                type: 'tabbed_select',
                title: '强调色文字颜色',
                value: 'auto',
                default: 'auto',
                options: { auto: '自动', custom: '自定义' },
                tab_values: ['auto', 'custom'],
                tab_titles: ['自动', '自定义'],
            },
        ],
        extraHtml: `<div class="oyiso-setting oyiso-setting-tabbed" data-setting-id="accent_text_mode">
            <div class="oyiso-setting-title"><span class="oyiso-setting-label">强调色文字颜色</span></div>
            <div class="oyiso-setting-body">
                <div id="oyiso-setting-tabmode" data-setting-control="oyiso-setting-tabmode" class="oyiso-settings-tabbar"></div>
                <div class="oyiso-settings-tab-panels" data-settings-tab-panels="oyiso-setting-tabmode">
                    <div class="oyiso-settings-tab-content" data-settings-tab="oyiso-setting-tabmode" data-tab-index="0">
                        <p class="oyiso-setting-description">自动模式</p>
                    </div>
                    <div class="oyiso-settings-tab-content" data-settings-tab="oyiso-setting-tabmode" data-tab-index="1" hidden>
                        <div class="oyiso-settings-nested-panel">自定义取色器</div>
                    </div>
                </div>
            </div>
        </div>`,
    });
    await settle();

    const input = f.document.querySelector('input[name="oyiso[accent_text_mode]"]');
    const tabs = [...f.document.querySelectorAll('#oyiso-setting-tabmode [role="tab"]')];
    const panels = [...f.document.querySelectorAll('[data-settings-tab="oyiso-setting-tabmode"]')];
    assert.ok(input);
    assert.equal(input.value, 'auto');
    assert.equal(tabs.length, 2);
    assert.equal(panels[0].hidden, false);
    assert.equal(panels[1].hidden, true);

    // Switch to 自定义 -> updates hidden input, reveals nested panel, and shows unsaved diff.
    tabs[1].click();
    await settle();
    assert.equal(input.value, 'custom');
    assert.equal(panels[0].hidden, true);
    assert.equal(panels[1].hidden, false);

    const unsavedTrigger = f.document.querySelector('.oyiso-settings-unsaved-trigger');
    assert.ok(unsavedTrigger, 'switching value-bound tab should mark settings unsaved');
    unsavedTrigger.click();
    await settle();
    assert.equal(f.document.querySelector('.oyiso-unsaved-item-summary')?.textContent, '自动 → 自定义');

    // Revert -> restores active tab, hidden input, and panel visibility cleanly.
    const revertBtn = f.document.querySelector('.oyiso-settings-revert');
    assert.ok(revertBtn);
    revertBtn.click();
    await settle();
    assert.equal(input.value, 'auto');
    assert.equal(panels[0].hidden, false);
    assert.equal(panels[1].hidden, true);
    assert.equal(f.document.querySelector('.oyiso-settings-unsaved-trigger'), null);
});

test('attached collapsible split button resets only its own module fields after confirmation and keeps sibling unsaved edits', async t => {
    const f = createFixture(t, {
        extraFields: [
            {
                key: 'oyiso-setting-mod-text',
                id: 'title',
                name: 'oyiso[oyiso_wc_checkout_maintenance_options][title]',
                type: 'text',
                title: '弹窗标题',
                value: 'Custom Title',
                default: 'Default Title',
            },
        ],
        extraHtml: `<div class="oyiso-setting oyiso-setting-has-config" data-setting-id="oyiso_mod_reset_test">
            <div class="oyiso-setting-config-head">
                <div class="oyiso-setting-title"><span class="oyiso-setting-label">下单维护测试</span></div>
                <div class="oyiso-setting-body">
                    <div class="oyiso-setting-switch-row">
                        <div class="oyiso-setting-config-trigger-slot" data-setting-collapsible-trigger="oyiso-setting-99"></div>
                    </div>
                </div>
            </div>
            <div class="oyiso-setting-config-body">
                <div class="oyiso-setting-attached-config" data-setting-id="oyiso_wc_checkout_maintenance_options">
                    <div class="oyiso-setting-body">
                        <div data-setting-collapsible="oyiso-setting-99" data-collapsible-label="配置" data-collapsible-attached="1" data-collapsible-reset-ids='["oyiso_wc_checkout_maintenance_options"]' data-collapsible-title="下单维护测试"></div>
                        <div data-setting-collapsible-body="oyiso-setting-99">
                            <div class="oyiso-setting">
                                <div class="oyiso-setting-body"><div data-setting-control="oyiso-setting-mod-text"></div></div>
                            </div>
                        </div>
                    </div>
                </div>
            </div>
        </div>`,
    });
    await settle();

    // Make an unsaved edit on an unrelated sibling setting first.
    const radioCards = [...f.document.querySelectorAll('.oyiso-radio-card .oyiso-choice-radio')];
    radioCards[1].click();
    await settle();
    assert.ok(f.document.querySelector('.oyiso-settings-unsaved-trigger'));

    // Split button has both toggle trigger and always-visible reset button.
    const group = f.document.querySelector('[data-setting-collapsible-trigger="oyiso-setting-99"] .oyiso-dependent-disclosure-group');
    assert.ok(group, 'split button group should render');
    const resetBtn = group.querySelector('.oyiso-dependent-disclosure-reset');
    assert.ok(resetBtn, 'module reset button should be always visible');

    let postedBody = null;
    f.window.fetch = async (_url, init) => {
        postedBody = Object.fromEntries(new URLSearchParams(init.body));
        return {
            ok: true,
            status: 200,
            async json() {
                return {
                    success: true,
                    data: {
                        notice: '已恢复默认设置',
                        errors: {},
                        options: {
                            oyiso_wc_checkout_maintenance_options: { title: 'Default Title' },
                        },
                    },
                };
            },
        };
    };

    // Click reset icon -> opens confirmation dialog.
    resetBtn.click();
    await settle();
    const dialogTitle = f.document.querySelector('.oyiso-settings-dialog-head')?.textContent || '';
    assert.match(dialogTitle, /下单维护测试/);

    const confirmBtn = f.document.querySelector('.oyiso-settings-dialog-confirm');
    assert.ok(confirmBtn);
    confirmBtn.click();
    await settle(40);

    assert.equal(postedBody?.operation, 'reset_fields');
    assert.equal(postedBody?.settings, '["oyiso_wc_checkout_maintenance_options"]');

    // Target module field reset in place to server default.
    const titleInput = f.document.querySelector('input[name="oyiso[oyiso_wc_checkout_maintenance_options][title]"]');
    assert.equal(titleInput.value, 'Default Title');

    // Sibling unsaved edit is preserved and ONLY that sibling remains in unsaved diff.
    const unsavedTrigger = f.document.querySelector('.oyiso-settings-unsaved-trigger');
    assert.ok(unsavedTrigger, 'unrelated sibling unsaved edit must remain tracked');
    unsavedTrigger.click();
    await settle();
    const unsavedItems = [...f.document.querySelectorAll('.oyiso-unsaved-item-title')].map(el => el.textContent);
    assert.deepEqual(unsavedItems, ['触发方式']);
});

test('revert toast includes an undo action that restores both single-item and top-bar reverts', async t => {
    const f = createFixture(t);
    await settle();

    const radioValue = () => f.document.querySelector('input[name="oyiso[woo_order_shipped_channel]"]:checked')?.value
        ?? f.document.querySelector('input[type="hidden"][name="oyiso[woo_order_shipped_channel]"]')?.value;
    const radioCards = [...f.document.querySelectorAll('.oyiso-radio-card .oyiso-choice-radio')];
    assert.equal(radioValue(), 'status');

    // Change value -> unsaved badge appears
    radioCards[1].click();
    await settle();
    assert.equal(radioValue(), 'ast');
    const unsavedTrigger = f.document.querySelector('.oyiso-settings-unsaved-trigger');
    assert.ok(unsavedTrigger);

    // 1. Single-item revert from top unsaved popover -> toast shows 撤销 button
    unsavedTrigger.click();
    await settle();
    const itemRevertBtn = f.document.querySelector('.oyiso-unsaved-item-revert');
    assert.ok(itemRevertBtn);
    itemRevertBtn.click();
    await settle();
    assert.equal(radioValue(), 'status');
    assert.equal(f.document.querySelector('.oyiso-settings-unsaved-trigger'), null);

    const undoBtn1 = f.document.querySelector('.oyiso-settings-toast-action');
    assert.ok(undoBtn1, 'single-item revert toast must offer an undo button');
    assert.equal(undoBtn1.textContent, '撤销');

    // Click 撤销 -> restores unsaved change and brings back unsaved badge
    undoBtn1.click();
    await settle();
    assert.equal(radioValue(), 'ast');
    assert.ok(f.document.querySelector('.oyiso-settings-unsaved-trigger'), 'undoing single-item revert must restore unsaved state');

    // 2. Top-bar full 撤回 button -> toast also offers 撤销 button
    const topRevertBtn = f.document.querySelector('.oyiso-settings-revert');
    assert.ok(topRevertBtn);
    topRevertBtn.click();
    await settle();
    assert.equal(radioValue(), 'status');
    assert.equal(f.document.querySelector('.oyiso-settings-unsaved-trigger'), null);

    const undoBtn2 = f.document.querySelector('.oyiso-settings-toast-action');
    assert.ok(undoBtn2, 'top-bar revert toast must offer an undo button');
    undoBtn2.click();
    await settle();
    assert.equal(radioValue(), 'ast');
    assert.ok(f.document.querySelector('.oyiso-settings-unsaved-trigger'), 'undoing top-bar revert must restore unsaved state');
});

test('command palette searches settings across pages, supports keyboard navigation, and deep-locates inside collapsed tabs', async t => {
    const f = createFixture(t, {
        extraMenu: [{
            id: 'storefront',
            title: '展示组',
            pages: [{ id: 'shop/storefront-display', title: '前台展示' }],
        }],
        extraFields: [
            {
                key: 'oyiso-setting-swatches-enabled',
                id: 'oyiso_wc_variation_swatches_enabled',
                name: 'oyiso[oyiso_wc_variation_swatches_enabled]',
                type: 'switcher',
                title: '变体色块与选规格',
                label: '展示颜色、图片和标签色块。',
                value: true,
                default: false,
            },
            {
                key: 'oyiso-setting-modal-sku',
                id: 'modal_show_sku',
                name: 'oyiso[oyiso_wc_variation_swatches_options][modal_show_sku]',
                type: 'switcher',
                title: '弹窗显示 SKU',
                label: '在快捷选规格弹窗头部展示当前变体编号。',
                value: true,
                default: true,
            },
            {
                key: 'oyiso-setting-card-size',
                id: 'card_swatch_size',
                name: 'oyiso[oyiso_wc_variation_swatches_options][card_swatch_size]',
                type: 'number',
                title: '卡片色块尺寸',
                desc: '控制商品列表卡片中色块的像素大小。',
                value: '26',
                default: '26',
            },
        ],
        extraTabs: [
            { key: 'oyiso-setting-swatches-tabs', titles: ['展示与交互', '外观与尺寸'] },
        ],
        extraSections: `
            <section class="oyiso-settings-section" data-section-id="shop/storefront-display" hidden>
                <div class="oyiso-settings-block">
                    <div class="oyiso-setting oyiso-setting-has-config" data-setting-id="oyiso_wc_variation_swatches_enabled">
                        <div class="oyiso-setting-config-head">
                            <div class="oyiso-setting-title"><span class="oyiso-setting-label">变体色块与选规格</span></div>
                            <div class="oyiso-setting-body">
                                <div class="oyiso-setting-switch-row">
                                    <div data-setting-control="oyiso-setting-swatches-enabled"></div>
                                    <div class="oyiso-setting-config-trigger-slot" data-setting-collapsible-trigger="oyiso-setting-swatches-cfg"></div>
                                </div>
                            </div>
                        </div>
                        <div class="oyiso-setting-config-body">
                            <div class="oyiso-setting-attached-config" data-setting-id="oyiso_wc_variation_swatches_options">
                                <div class="oyiso-setting-body">
                                    <div data-setting-collapsible="oyiso-setting-swatches-cfg" data-collapsible-label="配置" data-collapsible-attached="1"></div>
                                    <div data-setting-collapsible-body="oyiso-setting-swatches-cfg">
                                        <div id="oyiso-setting-swatches-tabs" class="oyiso-settings-tabbar"></div>
                                        <div class="oyiso-settings-tab-panels" data-settings-tab-panels="oyiso-setting-swatches-tabs">
                                            <div class="oyiso-settings-tab-content" id="oyiso-setting-swatches-tabs-panel-0" data-settings-tab="oyiso-setting-swatches-tabs" data-tab-index="0">
                                                <div class="oyiso-setting" data-setting-id="modal_show_sku">
                                                    <div class="oyiso-setting-title"><span class="oyiso-setting-label">弹窗显示 SKU</span></div>
                                                    <div class="oyiso-setting-body"><div data-setting-control="oyiso-setting-modal-sku"></div></div>
                                                </div>
                                            </div>
                                            <div class="oyiso-settings-tab-content" id="oyiso-setting-swatches-tabs-panel-1" data-settings-tab="oyiso-setting-swatches-tabs" data-tab-index="1" hidden>
                                                <div class="oyiso-setting" data-setting-id="card_swatch_size">
                                                    <div class="oyiso-setting-title"><span class="oyiso-setting-label">卡片色块尺寸</span></div>
                                                    <div class="oyiso-setting-body">
                                                        <div data-setting-control="oyiso-setting-card-size"></div>
                                                        <p class="oyiso-setting-description">控制商品列表卡片中色块的像素大小。</p>
                                                    </div>
                                                </div>
                                            </div>
                                        </div>
                                    </div>
                                </div>
                            </div>
                        </div>
                    </div>
                </div>
            </section>
        `,
    });
    await settle();

    // Open command palette via Ctrl+K
    f.window.dispatchEvent(new f.window.KeyboardEvent('keydown', { key: 'k', ctrlKey: true, bubbles: true }));
    await settle();

    const input = f.document.querySelector('.oyiso-command-input');
    assert.ok(input, 'Ctrl+K should open the centered command palette');

    // Multi-keyword search combining ancestor module + sub-setting title
    const setter = Object.getOwnPropertyDescriptor(f.window.HTMLInputElement.prototype, 'value').set;
    setter.call(input, '变体 尺寸');
    input.dispatchEvent(new f.window.Event('input', { bubbles: true }));
    await settle();

    const items = [...f.document.querySelectorAll('.oyiso-command-item')];
    assert.ok(items.length >= 1, 'multi-token search should find nested setting inside collapsed tab');
    assert.ok(items[0].textContent.includes('卡片色块尺寸'));
    assert.ok(items[0].textContent.includes('前台展示 › 变体色块与选规格 › 外观与尺寸'));
    assert.ok(items[0].querySelector('.oyiso-command-mark'), 'matched keywords should be highlighted with <mark>');

    // IME composition Enter must NOT close or navigate
    const imeEnter = new f.window.KeyboardEvent('keydown', { key: 'Enter', isComposing: true, bubbles: true });
    input.dispatchEvent(imeEnter);
    await settle();
    assert.ok(f.document.querySelector('.oyiso-command-input'), 'IME Enter should keep command palette open');

    // Real Enter selects the highlighted result -> switches page, opens collapsed config, switches tab, flashes target
    input.dispatchEvent(new f.window.KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
    await settle(280);

    assert.equal(f.document.querySelector('.oyiso-command-input'), null, 'selecting a result should close command palette');
    const targetSection = f.document.querySelector('section[data-section-id="shop/storefront-display"]');
    assert.equal(targetSection.hidden, false, 'target section should become visible');
    const disclosureTrigger = targetSection.querySelector('.oyiso-dependent-disclosure-trigger');
    assert.equal(disclosureTrigger.getAttribute('aria-expanded'), 'true', 'collapsed config card should auto-expand');
    const secondTabPanel = f.document.getElementById('oyiso-setting-swatches-tabs-panel-1');
    assert.equal(secondTabPanel.hidden, false, 'target anonymous tab should auto-switch');
    const sizeRow = f.document.querySelector('.oyiso-setting[data-setting-id="card_swatch_size"]');
    assert.ok(sizeRow.classList.contains('oyiso-setting-locate-target'), 'located setting should receive rounded highlight flash class');

    // Reopening via sidebar button shows 最近定位 with the recently jumped item
    const triggerBtn = f.document.querySelector('.oyiso-settings-search-trigger');
    assert.ok(triggerBtn, 'sidebar should render command palette trigger button');
    triggerBtn.click();
    await settle();
    const recentGroup = [...f.document.querySelectorAll('.oyiso-command-group-label')].map(el => el.textContent);
    assert.ok(recentGroup.includes('最近定位'), 'reopening with empty query should display 最近定位');
    const firstRecent = f.document.querySelector('.oyiso-command-item');
    assert.ok(firstRecent.textContent.includes('卡片色块尺寸'));
});

test('command palette locate redirects safely without mutating value-bound tabbed_select settings', async t => {
    const f = createFixture(t, {
        extraMenu: [{
            id: 'tabbed-select-test',
            title: '测试组',
            pages: [{ id: 'shop/test-tabbed-select', title: '测试页' }],
        }],
        extraFields: [
            {
                key: 'oyiso-setting-text-mode',
                id: 'accent_text_mode',
                name: 'oyiso[accent_text_mode]',
                type: 'tabbed_select',
                title: '强调色文字',
                value: 'auto',
                default: 'auto',
                options: { auto: '自动对比', custom: '自定义' },
                tab_values: ['auto', 'custom'],
                tab_titles: ['自动对比', '自定义'],
            },
            {
                key: 'oyiso-setting-text-color',
                id: 'accent_text_color',
                name: 'oyiso[accent_text_color]',
                type: 'text',
                title: '自定义文字色',
                value: '#ffffff',
                default: '#ffffff',
            },
        ],
        extraSections: `
            <section class="oyiso-settings-section" data-section-id="shop/test-tabbed-select" hidden>
                <div class="oyiso-settings-block">
                    <div class="oyiso-setting oyiso-setting-tabbed" data-setting-id="accent_text_mode">
                        <div class="oyiso-setting-title"><span class="oyiso-setting-label">强调色文字</span></div>
                        <div class="oyiso-setting-body">
                            <div id="oyiso-setting-text-mode" data-setting-control="oyiso-setting-text-mode" class="oyiso-settings-tabbar"></div>
                            <div class="oyiso-settings-tab-panels" data-settings-tab-panels="oyiso-setting-text-mode">
                                <div class="oyiso-settings-tab-content" id="oyiso-setting-text-mode-panel-0" data-settings-tab="oyiso-setting-text-mode" data-tab-index="0"></div>
                                <div class="oyiso-settings-tab-content" id="oyiso-setting-text-mode-panel-1" data-settings-tab="oyiso-setting-text-mode" data-tab-index="1" hidden>
                                    <div class="oyiso-settings-nested-panel">
                                        <div class="oyiso-setting" data-setting-id="accent_text_color">
                                            <div class="oyiso-setting-title"><span class="oyiso-setting-label">自定义文字色</span></div>
                                            <div class="oyiso-setting-body"><div data-setting-control="oyiso-setting-text-color"></div></div>
                                        </div>
                                    </div>
                                </div>
                            </div>
                        </div>
                    </div>
                </div>
            </section>
        `,
    });
    await settle();

    f.document.querySelector('.oyiso-settings-search-trigger').click();
    await settle();
    const input = f.document.querySelector('.oyiso-command-input');
    const setter = Object.getOwnPropertyDescriptor(f.window.HTMLInputElement.prototype, 'value').set;
    setter.call(input, '自定义文字色');
    input.dispatchEvent(new f.window.Event('input', { bubbles: true }));
    await settle();

    const first = f.document.querySelector('.oyiso-command-item');
    assert.ok(first && first.textContent.includes('自定义文字色'));
    first.click();
    await settle(60);

    // Must NOT mutate accent_text_mode from 'auto' to 'custom', nor mark form dirty
    const modeInput = f.document.querySelector('input[name="oyiso[accent_text_mode]"]');
    assert.equal(modeInput.value, 'auto', 'locating a hidden value-bound tab child must not mutate the saved option');
    assert.equal(f.document.querySelector('.oyiso-settings-unsaved-trigger'), null, 'form must remain clean');
    const parentRow = f.document.querySelector('.oyiso-setting[data-setting-id="accent_text_mode"]');
    assert.ok(parentRow.classList.contains('oyiso-setting-locate-target'), 'should highlight parent tabbed_select row instead');
});

test('single-choice fields render as inline radios (not segmented tabs) and nest dependent children inside parent body', async t => {
    const f = createFixture(t, {
        extraFields: [
            {
                key: 'oyiso-setting-card-mode',
                id: 'card_mode',
                name: 'oyiso[card_mode]',
                type: 'radio',
                inline: true,
                title: '卡片变体列表',
                value: 'hybrid',
                default: 'hybrid',
                options: { hybrid: '显示变体列表', modal: '不显示（仅弹窗）', off: '关闭' },
            },
            {
                key: 'oyiso-setting-card-max',
                id: 'card_max_swatches',
                name: 'oyiso[card_max_swatches]',
                type: 'number',
                title: '卡片最多显示数量',
                value: '5',
                default: '5',
            },
            {
                key: 'oyiso-setting-modal-sku',
                id: 'modal_show_sku',
                name: 'oyiso[modal_show_sku]',
                type: 'switcher',
                title: '弹窗显示 SKU 与库存',
                value: true,
                default: true,
            },
        ],
        extraHtml: `
            <div class="oyiso-setting oyiso-setting-radio" data-setting-id="card_mode">
                <div class="oyiso-setting-title"><span id="oyiso-setting-card-mode-label" class="oyiso-setting-label">卡片变体列表</span></div>
                <div class="oyiso-setting-body">
                    <div data-setting-control="oyiso-setting-card-mode"></div>
                    <div class="oyiso-setting-children">
                        <div class="oyiso-setting oyiso-setting-number" data-setting-id="card_max_swatches" data-setting-when='[["oyiso[card_mode]","==","hybrid"]]'>
                            <div class="oyiso-setting-title"><span id="oyiso-setting-card-max-label" class="oyiso-setting-label">卡片最多显示数量</span></div>
                            <div class="oyiso-setting-body"><div data-setting-control="oyiso-setting-card-max"></div></div>
                        </div>
                        <div class="oyiso-setting oyiso-setting-switcher" data-setting-id="modal_show_sku" data-setting-when='[["oyiso[card_mode]","!=","off"]]'>
                            <div class="oyiso-setting-title"><span id="oyiso-setting-modal-sku-label" class="oyiso-setting-label">弹窗显示 SKU 与库存</span></div>
                            <div class="oyiso-setting-body"><div data-setting-control="oyiso-setting-modal-sku"></div></div>
                        </div>
                    </div>
                </div>
            </div>
        `,
    });
    await settle();

    // GroupField button_set (mode) also renders as inline radio, never .oyiso-segmented, and nests dependent message inside mode.
    const groupModeRow = f.document.querySelector('.oyiso-setting-group-body .oyiso-setting[data-setting-id="mode"]');
    assert.ok(groupModeRow, 'group mode row should render');
    assert.equal(groupModeRow.querySelector('.oyiso-segmented'), null, 'button_set must not render as segmented tabs');
    assert.ok(groupModeRow.querySelector('.oyiso-choice-list.is-inline .oyiso-choice-radio'), 'button_set renders as inline radio');
    const groupChildren = groupModeRow.querySelector(':scope > .oyiso-setting-body > .oyiso-setting-children');
    assert.ok(groupChildren, 'group dependent field should be nested inside parent .oyiso-setting-children');
    assert.ok(groupChildren.querySelector('[data-setting-id="message"]'), 'message field lives inside mode children');
    assert.ok(groupChildren.classList.contains('oyiso-setting-children-empty'), 'empty children container collapses when hidden');

    // Switching group mode to disabled reveals message and clears empty state on container.
    const groupRadios = [...groupModeRow.querySelectorAll('.oyiso-choice-radio')];
    groupRadios[1].click();
    await settle();
    assert.equal(groupChildren.classList.contains('oyiso-setting-children-empty'), false);
    assert.equal(groupChildren.querySelector('[data-setting-id="message"]').classList.contains('oyiso-setting-dependent-hidden'), false);

    // Multi-child radio card_mode transitions: hybrid (2 visible) -> modal (1 visible) -> off (0 visible, container empty).
    const cardModeRow = f.document.querySelector('.oyiso-setting[data-setting-id="card_mode"]');
    const cardChildren = cardModeRow.querySelector(':scope > .oyiso-setting-body > .oyiso-setting-children');
    const maxRow = cardChildren.querySelector('[data-setting-id="card_max_swatches"]');
    const skuRow = cardChildren.querySelector('[data-setting-id="modal_show_sku"]');
    assert.equal(cardModeRow.querySelector('.oyiso-segmented'), null);
    assert.equal(cardChildren.classList.contains('oyiso-setting-children-empty'), false);
    assert.equal(maxRow.classList.contains('oyiso-setting-dependent-hidden'), false);
    assert.equal(skuRow.classList.contains('oyiso-setting-dependent-hidden'), false);

    const cardRadios = [...cardModeRow.querySelectorAll(':scope > .oyiso-setting-body > [data-setting-control] .oyiso-choice-radio')];
    cardRadios[1].click(); // modal
    await settle();
    assert.equal(cardChildren.classList.contains('oyiso-setting-children-empty'), false, 'container stays non-empty while modal_show_sku remains visible');
    assert.equal(maxRow.classList.contains('oyiso-setting-dependent-hidden'), true);
    assert.equal(skuRow.classList.contains('oyiso-setting-dependent-hidden'), false);

    cardRadios[2].click(); // off
    await settle();
    assert.equal(cardChildren.classList.contains('oyiso-setting-children-empty'), true, 'container collapses once all children hide');
    assert.equal(skuRow.classList.contains('oyiso-setting-dependent-hidden'), true);
});

test('GroupField renders value-bound tabbed sub-fields as segmented tabs switching panel content and syncing hidden input', async t => {
    const f = createFixture(t, {
        extraFields: [
            {
                key: 'oyiso-setting-tabbed-group',
                id: 'shipping_rules_tabbed',
                name: 'oyiso[shipping_rules_tabbed]',
                type: 'group',
                title: '测试规则',
                value: [{ mode: 'hide', message: 'Maintenance' }],
                fields: [
                    {
                        id: 'mode',
                        type: 'tabbed',
                        title: '前台展示方式',
                        default: 'hide',
                        tabs: [
                            { value: 'hide', title: '隐藏', desc: '隐藏该运输方式。', fields: [] },
                            {
                                value: 'disabled',
                                title: '置灰',
                                desc: '保留选项并禁止勾选。',
                                fields: [
                                    { id: 'message', type: 'textarea', title: '客户提示', default: 'Maintenance' },
                                ],
                            },
                        ],
                    },
                ],
            },
        ],
        extraHtml: `<div class="oyiso-setting" data-setting-id="shipping_rules_tabbed">
            <div class="oyiso-setting-body"><div data-setting-control="oyiso-setting-tabbed-group"></div></div>
        </div>`,
    });
    await settle();

    const group = f.document.querySelector('[data-setting-group="shipping_rules_tabbed"]');
    const modeRow = group.querySelector('[data-setting-id="mode"]');
    const hiddenInput = modeRow.querySelector('input[type="hidden"][name="oyiso[shipping_rules_tabbed][0][mode]"]');
    const tabs = [...modeRow.querySelectorAll('.oyiso-segmented [role="tab"]')];
    const panels = [...modeRow.querySelectorAll('[data-settings-tab]')];
    assert.ok(hiddenInput);
    assert.equal(hiddenInput.value, 'hide');
    assert.equal(tabs.length, 2);
    assert.equal(panels[0].hidden, false);
    assert.equal(panels[1].hidden, true);

    tabs[1].click();
    await settle();
    assert.equal(hiddenInput.value, 'disabled');
    assert.equal(panels[0].hidden, true);
    assert.equal(panels[1].hidden, false);
    assert.ok(panels[1].querySelector('textarea[name="oyiso[shipping_rules_tabbed][0][message]"]'));
    assert.ok(f.document.querySelector('.oyiso-settings-unsaved-trigger'), 'switching group tabbed value marks form unsaved');
});

test('SettingsSegmentedTabs animates outer panel height and survives mid-transition thumb re-render for both GroupField and PHP panels', async t => {
    const f = createFixture(t, {
        extraFields: [
            {
                key: 'oyiso-setting-tabmode-motion',
                id: 'accent_text_mode',
                name: 'oyiso[accent_text_mode]',
                type: 'tabbed_select',
                title: '强调色文字颜色',
                value: 'auto',
                default: 'auto',
                options: { auto: '自动', custom: '自定义' },
                tab_values: ['auto', 'custom'],
                tab_titles: ['自动', '自定义'],
            },
            {
                key: 'oyiso-setting-tabbed-group-motion',
                id: 'shipping_rules_motion',
                name: 'oyiso[shipping_rules_motion]',
                type: 'group',
                title: '维护规则',
                value: [{ mode: 'hide', message: 'Maintenance' }],
                fields: [
                    {
                        id: 'mode',
                        type: 'tabbed',
                        title: '前台展示方式',
                        default: 'hide',
                        tabs: [
                            { value: 'hide', title: '隐藏', desc: '隐藏该运输方式。', fields: [] },
                            {
                                value: 'disabled',
                                title: '置灰',
                                desc: '保留选项并禁止勾选。',
                                fields: [
                                    { id: 'message', type: 'textarea', title: '客户提示', default: 'Maintenance' },
                                ],
                            },
                        ],
                    },
                ],
            },
        ],
        extraHtml: `<div class="oyiso-setting oyiso-setting-tabbed" data-setting-id="accent_text_mode">
            <div class="oyiso-setting-title"><span class="oyiso-setting-label">强调色文字颜色</span></div>
            <div class="oyiso-setting-body">
                <div id="oyiso-setting-tabmode-motion" data-setting-control="oyiso-setting-tabmode-motion" class="oyiso-settings-tabbar"></div>
                <div class="oyiso-settings-tab-panels" data-settings-tab-panels="oyiso-setting-tabmode-motion">
                    <div class="oyiso-settings-tab-content" data-settings-tab="oyiso-setting-tabmode-motion" data-tab-index="0">自动</div>
                    <div class="oyiso-settings-tab-content" data-settings-tab="oyiso-setting-tabmode-motion" data-tab-index="1" hidden>自定义</div>
                </div>
            </div>
        </div>
        <div class="oyiso-setting" data-setting-id="shipping_rules_motion">
            <div class="oyiso-setting-body"><div data-setting-control="oyiso-setting-tabbed-group-motion"></div></div>
        </div>`,
    });
    await settle();

    const instrumentTabMotion = (tabRoot, heights) => {
        const tabs = [...tabRoot.querySelectorAll('.oyiso-segmented [role="tab"]')];
        tabs.forEach((tab, idx) => {
            Object.defineProperty(tab, 'offsetLeft', { configurable: true, get: () => idx * 64 + 3 });
            Object.defineProperty(tab, 'offsetWidth', { configurable: true, get: () => 60 });
        });
        const panelsWrap = tabRoot.querySelector('.oyiso-settings-tab-panels');
        const panels = [...panelsWrap.children].filter(node => node.hasAttribute('data-settings-tab'));
        const animCalls = [];
        const makeMockAnim = (target, keyframes, options) => {
            const listeners = { finish: [], cancel: [] };
            const record = {
                target,
                keyframes,
                options,
                cancelled: false,
                finished: false,
                addEventListener(type, fn) {
                    (listeners[type] ||= []).push(fn);
                },
                finish() {
                    if (record.finished || record.cancelled) return;
                    record.finished = true;
                    for (const fn of listeners.finish.splice(0)) fn();
                },
                cancel() {
                    if (record.cancelled) return;
                    record.cancelled = true;
                    for (const fn of listeners.cancel.splice(0)) fn();
                },
            };
            animCalls.push(record);
            return record;
        };

        // Simulate real browser layout: flow height equals the sum of non-hidden, in-flow child panels.
        panelsWrap.getBoundingClientRect = () => {
            let h = 0;
            for (let i = 0; i < panels.length; i++) {
                if (!panels[i].hidden && panels[i].style.position !== 'absolute') {
                    h += heights[i];
                }
            }
            return { top: 0, bottom: h, left: 0, right: 400, width: 400, height: h };
        };
        panelsWrap.animate = (kf, opts) => makeMockAnim(panelsWrap, kf, opts);
        for (const panel of panels) {
            panel.animate = (kf, opts) => makeMockAnim(panel, kf, opts);
        }
        return { tabs, panelsWrap, panels, animCalls };
    };

    // 1. GroupField inline React-rendered tabbed field (运输方式维护 -> 前台展示方式)
    const groupModeRow = f.document.querySelector('[data-setting-group="shipping_rules_motion"] [data-setting-id="mode"]');
    const groupMotion = instrumentTabMotion(groupModeRow, [24, 180]);
    assert.equal(groupMotion.panels[0].hidden, false);
    assert.equal(groupMotion.panels[1].hidden, true);

    groupMotion.tabs[1].click();
    await settle();

    const expandHeightAnim = groupMotion.animCalls.find(call => call.target === groupMotion.panelsWrap);
    assert.ok(expandHeightAnim, 'GroupField segmented tab switch must animate outer panelsWrap height');
    assert.deepEqual(Array.from(expandHeightAnim.keyframes, k => k.height), ['24px', '180px']);
    assert.equal(expandHeightAnim.options.duration, 260);
    assert.equal(groupMotion.panelsWrap.style.overflow, 'hidden');
    // Mid-transition thumb re-render must NOT hide the outgoing panel before its exit animation finishes.
    assert.equal(groupMotion.panels[0].hidden, false);
    assert.equal(groupMotion.panels[0].style.position, 'absolute');

    for (const call of [...groupMotion.animCalls]) call.finish();
    assert.equal(groupMotion.panels[0].hidden, true);
    assert.equal(groupMotion.panels[0].style.position, '');
    assert.equal(groupMotion.panelsWrap.style.overflow, '');

    // Switch back from 置灰 (180px) -> 隐藏 (24px)
    groupMotion.animCalls.length = 0;
    groupMotion.tabs[0].click();
    await settle();

    const shrinkHeightAnim = groupMotion.animCalls.find(call => call.target === groupMotion.panelsWrap);
    assert.ok(shrinkHeightAnim, 'GroupField segmented tab switch back must animate height shrink');
    assert.deepEqual(Array.from(shrinkHeightAnim.keyframes, k => k.height), ['180px', '24px']);
    for (const call of [...groupMotion.animCalls]) call.finish();
    assert.equal(groupMotion.panels[0].hidden, false);
    assert.equal(groupMotion.panels[1].hidden, true);

    // 2. External PHP-rendered tabbed_select field uses the exact same unified motion controller
    const phpRow = f.document.querySelector('[data-setting-id="accent_text_mode"]');
    const phpMotion = instrumentTabMotion(phpRow, [28, 136]);
    phpMotion.tabs[1].click();
    await settle();

    const phpHeightAnim = phpMotion.animCalls.find(call => call.target === phpMotion.panelsWrap);
    assert.ok(phpHeightAnim, 'PHP-rendered tabbed_select must animate outer panelsWrap height');
    assert.deepEqual(Array.from(phpHeightAnim.keyframes, k => k.height), ['28px', '136px']);
    for (const call of [...phpMotion.animCalls]) call.finish();
    assert.equal(phpMotion.panels[0].hidden, true);
    assert.equal(phpMotion.panels[1].hidden, false);
});

test('settings UI uses Base UI SettingsTooltip instead of native title attributes and composes cleanly with Menu.Trigger', async t => {
    const f = createFixture(t, {
        extraFields: [
            {
                key: 'oyiso-setting-secret-tip',
                id: 'api_secret_tip',
                name: 'oyiso[api_secret_tip]',
                type: 'text',
                title: 'API Secret',
                value: 'sk-123',
                attributes: { type: 'password' },
            },
        ],
        extraHtml: `<div class="oyiso-setting" data-setting-id="api_secret_tip">
            <div class="oyiso-setting-body"><div data-setting-control="oyiso-setting-secret-tip"></div></div>
        </div>`,
    });
    await settle();

    // No interactive element on the settings page should carry a native browser title tooltip.
    assert.equal(f.document.querySelectorAll('[title]:not(iframe)').length, 0);

    // Focusing a Tooltip-wrapped button opens the styled Base UI tooltip popup.
    const secretToggle = f.document.querySelector('.oyiso-secret-toggle');
    assert.ok(secretToggle);
    assert.equal(secretToggle.getAttribute('title'), null);
    secretToggle.focus();
    await settle();
    const secretTooltip = f.document.querySelector('.oyiso-settings-tooltip');
    assert.ok(secretTooltip, 'focusing secret toggle should open SettingsTooltip');
    assert.equal(secretTooltip.textContent.trim(), '显示密钥');

    // Composing SettingsTooltip with Menu.Trigger keeps Menu opening & closes tooltip on click.
    const moreBtn = f.document.querySelector('.oyiso-settings-more');
    assert.ok(moreBtn);
    assert.equal(moreBtn.getAttribute('title'), null);
    moreBtn.focus();
    await settle();
    const menuTooltip = f.document.querySelector('.oyiso-settings-tooltip');
    assert.ok(menuTooltip, 'focusing Menu.Trigger should open SettingsTooltip');
    assert.equal(menuTooltip.textContent.trim(), '恢复选项');

    moreBtn.click();
    await settle();
    assert.ok(f.document.querySelector('.oyiso-settings-menu'), 'clicking Tooltip-wrapped Menu.Trigger must still open the menu');
    assert.equal(f.document.querySelector('.oyiso-settings-tooltip'), null, 'clicking Menu.Trigger should dismiss its tooltip');
});

test('multiple toasts stack with Base UI index/behind attributes, expand on hover, and promote smoothly on close', async t => {
    const f = createFixture(t);
    await settle();

    // Modify two distinct settings so reverting each spawns two stacked toasts.
    const switchBtn = f.document.querySelector('#oyiso-setting-2');
    const radioCards = [...f.document.querySelectorAll('.oyiso-radio-card .oyiso-choice-radio')];
    switchBtn.click();
    radioCards[1].click();
    await settle();

    const unsavedTrigger = f.document.querySelector('.oyiso-settings-unsaved-trigger');
    assert.ok(unsavedTrigger);
    unsavedTrigger.click();
    await settle();

    const revertButtons = [...f.document.querySelectorAll('.oyiso-unsaved-item-revert')];
    assert.equal(revertButtons.length, 2);
    revertButtons[0].click();
    await settle();
    revertButtons[1].click();
    await settle();

    const viewport = f.document.querySelector('.oyiso-settings-toasts');
    assert.ok(viewport);
    const toasts = [...viewport.querySelectorAll('.oyiso-settings-toast')];
    assert.equal(toasts.length, 2, 'reverting two settings should stack two toasts');
    assert.equal(toasts[0].style.getPropertyValue('--toast-index'), '0');
    assert.equal(toasts[1].style.getPropertyValue('--toast-index'), '1');
    assert.equal(toasts[0].querySelector('.oyiso-settings-toast-content').hasAttribute('data-behind'), false);
    assert.equal(toasts[1].querySelector('.oyiso-settings-toast-content').hasAttribute('data-behind'), true);

    // Hovering viewport expands the stack so all toasts fan out cleanly, and leaving folds it back.
    toasts[0].dispatchEvent(new f.window.MouseEvent('mouseover', { bubbles: true }));
    await settle();
    assert.equal(viewport.hasAttribute('data-expanded'), true);
    assert.equal(toasts[0].hasAttribute('data-expanded'), true);
    assert.equal(toasts[1].hasAttribute('data-expanded'), true);
    assert.equal(toasts[1].querySelector('.oyiso-settings-toast-content').hasAttribute('data-expanded'), true);

    toasts[0].dispatchEvent(new f.window.MouseEvent('mouseout', { bubbles: true, relatedTarget: f.document.body }));
    await settle();
    assert.equal(viewport.hasAttribute('data-expanded'), false);

    // Closing the frontmost toast promotes the behind toast smoothly to index 0.
    toasts[0].querySelector('.oyiso-settings-toast-close').click();
    await settle();
    const remaining = [...viewport.querySelectorAll('.oyiso-settings-toast')];
    assert.equal(remaining.length, 1);
    assert.equal(remaining[0].style.getPropertyValue('--toast-index'), '0');
    assert.equal(remaining[0].querySelector('.oyiso-settings-toast-content').hasAttribute('data-behind'), false);
});

test('refreshable MultiSelect places refresh button to the right, fetches latest options via AJAX, and tracks dirty state cleanly', async t => {
    const fetchCalls = [];
    const f = createFixture(t, {
        extraFields: [
            {
                key: 'oyiso-setting-refresh-multi',
                id: 'opt-disable-comments-post-types',
                name: 'oyiso[opt-disable-comments-post-types]',
                type: 'select',
                multiple: true,
                refreshable: true,
                title: '',
                label: '禁用的内容类型',
                placeholder: '选择要禁用的内容类型',
                value: ['post'],
                default: [],
                options: { post: '文章', page: '页面' },
            },
        ],
        extraHtml: `
            <div class="oyiso-setting oyiso-setting-select" data-setting-id="opt-disable-comments-post-types">
                <div class="oyiso-setting-body">
                    <div data-setting-control="oyiso-setting-refresh-multi"></div>
                </div>
            </div>
        `,
    });

    f.window.fetch = async (url, opts) => {
        const body = opts?.body instanceof f.window.URLSearchParams
            ? Object.fromEntries(opts.body.entries())
            : {};
        fetchCalls.push({ url: String(url), body });
        return {
            ok: true,
            json: async () => ({
                success: true,
                data: {
                    options: {
                        post: '文章',
                        page: '页面',
                        portfolio: '作品集',
                    },
                },
            }),
        };
    };

    await settle();

    const row = f.document.querySelector('[data-setting-id="opt-disable-comments-post-types"] .oyiso-combobox-row');
    assert.ok(row, 'refreshable multi-select must render inside .oyiso-combobox-row');
    const combobox = row.querySelector('.oyiso-combobox');
    const refreshBtn = row.querySelector('.oyiso-combobox-refresh');
    assert.ok(combobox && refreshBtn, 'refresh button should appear alongside combobox');
    assert.equal(refreshBtn.getAttribute('title'), null, 'refresh button must use SettingsTooltip instead of native title');

    // Clicking refresh fetches latest options via AJAX without falsely marking the form dirty
    refreshBtn.click();
    await settle();

    assert.equal(fetchCalls.length, 1);
    assert.equal(fetchCalls[0].body.action, 'oyiso_refresh_field_options');
    assert.equal(fetchCalls[0].body.field_id, 'opt-disable-comments-post-types');
    assert.equal(f.document.querySelector('.oyiso-settings-unsaved-trigger'), null, 'refreshing options must not mark form unsaved');
    assert.ok(
        f.document.querySelector('.oyiso-settings-toast')?.textContent.includes('已刷新可选项（共 3 项）'),
        'refreshing options should display a toast with updated item count'
    );

    // Opening popup shows newly fetched option and selecting it updates hidden inputs + dirty state with fresh label
    row.querySelector('.oyiso-combobox-trigger').click();
    await settle();
    const options = [...f.document.querySelectorAll('.oyiso-combobox-option')];
    const portfolioOption = options.find(el => el.textContent.includes('作品集'));
    assert.ok(portfolioOption, 'newly fetched option should appear in combobox popup');
    portfolioOption.click();
    await settle();

    const hiddenValues = [...f.document.querySelectorAll('input[name="oyiso[opt-disable-comments-post-types][]"]')].map(el => el.value);
    assert.deepEqual(hiddenValues, ['post', 'portfolio']);
    const unsavedTrigger = f.document.querySelector('.oyiso-settings-unsaved-trigger');
    assert.ok(unsavedTrigger, 'selecting refreshed option must mark form unsaved');
    unsavedTrigger.click();
    await settle();
    assert.ok(
        f.document.querySelector('.oyiso-unsaved-popover')?.textContent.includes('作品集'),
        'unsaved changes popover should display the refreshed option label'
    );
});

test('refreshable SingleSelect and GroupField CascaderField refresh dynamic options via AJAX and sync across rows', async t => {
    const fetchCalls = [];
    const f = createFixture(t, {
        extraFields: [
            {
                key: 'oyiso-setting-refresh-single',
                id: 'card_primary_attribute',
                name: 'oyiso[oyiso_wc_variation_swatches_options][card_primary_attribute]',
                type: 'select',
                refreshable: true,
                title: '卡片主属性',
                value: '',
                default: '',
                options: { '': '自动', pa_color: '颜色' },
            },
            {
                key: 'oyiso-setting-shipping-group',
                id: 'oyiso_wc_shipping_maintenance_rules',
                name: 'oyiso[oyiso_wc_shipping_maintenance_rules]',
                type: 'group',
                title: '运输方式维护',
                button_title: '新增维护规则',
                accordion_title_prefix: '维护规则',
                value: [
                    { method: '', enabled: '1' },
                    { method: '', enabled: '1' },
                ],
                default: [],
                fields: [
                    {
                        id: 'method',
                        type: 'cascader',
                        title: '运输方式',
                        refreshable: true,
                        placeholder: '选择配送区域 / 运输方式',
                        options: [],
                        settings: { no_results_text: '暂无已启用的运输方式' },
                    },
                    {
                        id: 'enabled',
                        type: 'switcher',
                        title: '进入维护',
                        default: true,
                    },
                ],
            },
        ],
        extraHtml: `
            <div class="oyiso-setting oyiso-setting-select" data-setting-id="card_primary_attribute">
                <div class="oyiso-setting-body">
                    <div data-setting-control="oyiso-setting-refresh-single"></div>
                </div>
            </div>
            <div class="oyiso-setting oyiso-setting-group" data-setting-id="oyiso_wc_shipping_maintenance_rules">
                <div class="oyiso-setting-body">
                    <div data-setting-control="oyiso-setting-shipping-group"></div>
                </div>
            </div>
        `,
    });

    f.window.fetch = async (url, opts) => {
        const body = opts?.body instanceof f.window.URLSearchParams
            ? Object.fromEntries(opts.body.entries())
            : {};
        fetchCalls.push({ url: String(url), body });
        if (body.field_id === 'card_primary_attribute') {
            return {
                ok: true,
                json: async () => ({
                    success: true,
                    data: { options: { '': '自动', pa_color: '颜色', pa_flavor: '口味' } },
                }),
            };
        }
        return {
            ok: true,
            json: async () => ({
                success: true,
                data: {
                    options: [
                        {
                            value: 'zone:1',
                            label: '波兰',
                            children: [
                                { value: 'flat_rate:1', label: 'InPost 快递', meta: 'flat_rate:1' },
                            ],
                        },
                    ],
                },
            }),
        };
    };

    await settle();

    // 1. SingleSelect renders refresh button right beside trigger and loads fresh options
    const singleRow = f.document.querySelector('[data-setting-id="card_primary_attribute"] .oyiso-select-refresh-row');
    assert.ok(singleRow, 'refreshable SingleSelect must render inside .oyiso-select-refresh-row');
    const singleRefresh = singleRow.querySelector('.oyiso-combobox-refresh');
    assert.ok(singleRefresh && !singleRefresh.disabled);
    singleRefresh.click();
    await settle();
    assert.equal(fetchCalls[0]?.body.field_id, 'card_primary_attribute');
    singleRow.querySelector('.oyiso-settings-select').click();
    await settle();
    assert.ok(
        [...f.document.querySelectorAll('.oyiso-combobox-option')].some(el => el.textContent.includes('口味')),
        'refreshed SingleSelect option should appear in select popup'
    );

    // 2. GroupField CascaderField stays refreshable even when initially empty, and syncs across sibling rows
    const groupTriggers = [...f.document.querySelectorAll('[data-setting-group="oyiso_wc_shipping_maintenance_rules"] .oyiso-setting-group-trigger')];
    groupTriggers.forEach(btn => btn.click());
    await settle();

    const cascaderRows = [...f.document.querySelectorAll('[data-setting-id="method"] .oyiso-select-refresh-row')];
    assert.equal(cascaderRows.length, 2, 'each shipping rule row should render a refreshable cascader');
    assert.equal(cascaderRows[0].querySelector('.oyiso-cascader-trigger').disabled, true, 'empty cascader trigger starts disabled');
    const firstRefresh = cascaderRows[0].querySelector('.oyiso-combobox-refresh');
    assert.equal(firstRefresh.disabled, false, 'refresh button must remain enabled even when cascader has no initial options');

    firstRefresh.click();
    await settle();
    assert.equal(fetchCalls[1]?.body.field_id, 'method');
    assert.equal(cascaderRows[0].querySelector('.oyiso-cascader-trigger').disabled, false, 'first cascader enables after refresh');
    assert.equal(cascaderRows[1].querySelector('.oyiso-cascader-trigger').disabled, false, 'sibling cascader syncs refreshed options automatically');
});

test('searchable select and compact inputs override WordPress forms.css 40px min-height and padding', async t => {
    const langOptions = Object.fromEntries(
        Array.from({ length: 14 }, (_, i) => [`lang_${i}`, `Language ${i}`])
    );
    const f = createFixture(t, {
        extraFields: [
            {
                key: 'oyiso-setting-lang',
                id: 'agent_reply_language',
                name: 'oyiso[agent_reply_language]',
                type: 'select',
                title: '回复语言',
                value: 'lang_0',
                options: langOptions,
            },
            {
                key: 'oyiso-setting-multi',
                id: 'opt-disable-comments-post-types',
                name: 'oyiso[opt-disable-comments-post-types]',
                type: 'select',
                multiple: true,
                title: '禁用类型',
                value: ['post'],
                options: { post: '文章', page: '页面' },
            },
        ],
        extraHtml: `
            <div class="oyiso-setting oyiso-setting-select" data-setting-id="agent_reply_language">
                <div class="oyiso-setting-body">
                    <div data-setting-control="oyiso-setting-lang"></div>
                </div>
            </div>
            <div class="oyiso-setting oyiso-setting-select" data-setting-id="opt-disable-comments-post-types">
                <div class="oyiso-setting-body">
                    <div data-setting-control="oyiso-setting-multi"></div>
                </div>
            </div>
            <div class="oyiso-rich-editor-link-row">
                <input type="url" class="oyiso-rich-editor-link-input" value="" />
            </div>
        `,
    });

    // Inject WordPress core forms.css input[type=...] baseline (specificity 0,1,1) before plugin stylesheets
    const wpFormsStyle = f.document.createElement('style');
    wpFormsStyle.textContent = `
        input[type="text"], input[type="url"], input[type="search"] {
            padding: 0 12px;
            min-height: 40px;
        }
    `;
    const pluginStyle = f.document.createElement('style');
    pluginStyle.textContent = fs.readFileSync(path.join(repo, 'src/admin/assets/settings.css'), 'utf8');
    f.document.head.append(wpFormsStyle, pluginStyle);

    await settle();

    // Open searchable select dropdown
    f.document.querySelector('#oyiso-setting-lang').click();
    await settle();

    const searchInput = f.document.querySelector('.oyiso-select-search-input');
    assert.ok(searchInput, 'searchable select should render search input');
    const searchStyle = f.window.getComputedStyle(searchInput);
    assert.equal(searchStyle.minHeight, '0px');
    assert.equal(searchStyle.height, '24px');
    assert.equal(searchStyle.paddingLeft, '0px');

    const comboInput = f.document.querySelector('.oyiso-combobox-input');
    assert.ok(comboInput);
    const comboStyle = f.window.getComputedStyle(comboInput);
    assert.equal(comboStyle.minHeight, '26px');
    assert.equal(comboStyle.height, '26px');

    const linkInput = f.document.querySelector('.oyiso-rich-editor-link-input');
    const linkStyle = f.window.getComputedStyle(linkInput);
    assert.equal(linkStyle.minHeight, '30px');
    assert.equal(linkStyle.height, '30px');
});

test('sidebar pins brand title and search box outside the scrollable menu viewport and toggles scrolled border', async t => {
    const f = createFixture(t);
    await settle();

    const header = f.document.querySelector('.oyiso-settings-sidebar-header');
    const viewport = f.document.querySelector('.oyiso-settings-sidebar-viewport');
    assert.ok(header && viewport, 'sidebar should split pinned header and scrollable viewport');

    const brand = header.querySelector('.oyiso-settings-brand-row');
    const search = header.querySelector('.oyiso-settings-search-trigger');
    assert.ok(brand && search, 'brand title and search trigger must reside inside pinned header');
    assert.equal(viewport.contains(brand), false, 'brand title must stay outside scroll viewport');
    assert.equal(viewport.contains(search), false, 'search box must stay outside scroll viewport');
    assert.ok(viewport.querySelector('.oyiso-settings-accordion'), 'menu groups must reside inside scroll viewport');

    assert.equal(header.getAttribute('data-scrolled'), null);
    viewport.scrollTop = 48;
    viewport.dispatchEvent(new f.window.Event('scroll'));
    await settle();
    assert.equal(header.getAttribute('data-scrolled'), 'true');

    viewport.scrollTop = 0;
    viewport.dispatchEvent(new f.window.Event('scroll'));
    await settle();
    assert.equal(header.getAttribute('data-scrolled'), null);
});

test('OverlayScrollBox fade toggles top and bottom gradient mask attributes based on scroll edges', async t => {
    const f = createFixture(t);
    await settle();

    const scrollHost = f.document.querySelector('.oyiso-settings-sidebar-scroll');
    const viewport = f.document.querySelector('.oyiso-settings-sidebar-viewport');
    assert.ok(scrollHost && viewport, 'sidebar scroll host and viewport should exist');
    assert.ok(scrollHost.classList.contains('oyiso-scroll-fade'), 'fade-enabled scroll host should have oyiso-scroll-fade class');
    assert.ok(viewport.classList.contains('oyiso-scroll-fade-viewport'), 'fade-enabled viewport should have oyiso-scroll-fade-viewport class');

    let clientHeight = 400;
    let scrollHeight = 800;
    Object.defineProperty(viewport, 'clientHeight', { configurable: true, get: () => clientHeight });
    Object.defineProperty(viewport, 'scrollHeight', { configurable: true, get: () => scrollHeight });

    // 1. At top with vertical overflow: bottom fade only.
    viewport.scrollTop = 0;
    f.window.dispatchEvent(new f.window.Event('resize'));
    assert.equal(viewport.getAttribute('data-fade-top'), null, 'no top fade at scrollTop 0');
    assert.equal(viewport.getAttribute('data-fade-bottom'), 'true', 'bottom fade active when content overflows below');

    // 2. Scrolled to middle: both top and bottom fades active.
    viewport.scrollTop = 120;
    viewport.dispatchEvent(new f.window.Event('scroll'));
    assert.equal(viewport.getAttribute('data-fade-top'), 'true', 'top fade active when scrolled down');
    assert.equal(viewport.getAttribute('data-fade-bottom'), 'true', 'bottom fade remains active in middle');

    // 3. Scrolled to bottom (within 1px subpixel tolerance): top fade only.
    viewport.scrollTop = 399.5;
    viewport.dispatchEvent(new f.window.Event('scroll'));
    assert.equal(viewport.getAttribute('data-fade-top'), 'true', 'top fade remains active at bottom');
    assert.equal(viewport.getAttribute('data-fade-bottom'), null, 'bottom fade clears at bottom within 1px tolerance');

    // 4. No overflow: neither fade active.
    scrollHeight = 360;
    viewport.scrollTop = 0;
    f.window.dispatchEvent(new f.window.Event('resize'));
    assert.equal(viewport.getAttribute('data-fade-top'), null, 'no top fade when content fits');
    assert.equal(viewport.getAttribute('data-fade-bottom'), null, 'no bottom fade when content fits');
});

test('welcome onboarding opens automatically on fresh sites, applies presets/toggles, and offers AI model shortcut toast', async t => {
    const f = createFixture(t, {
        extraSchema: {
            onboarding: {
                completed: false,
                shouldShow: true,
                hasWooCommerce: true,
                hasElementor: true,
                hasSeopress: true,
                hasAgentProviders: false,
                current: {
                    oyiso_wc_variation_swatches_enabled: false,
                    oyiso_wc_post_product_cards_enabled: false,
                    oyiso_wc_variation_split_enabled: false,
                    oyiso_wc_product_table_enabled: false,
                    oyiso_wc_variation_quick_ops: {
                        oyiso_wc_quick_attributes_enabled: false,
                        oyiso_wc_variation_inline_enabled: false,
                        oyiso_wc_variation_image_match_enabled: false,
                        oyiso_wc_variation_sku_batch_enabled: false,
                        oyiso_wc_variation_inline_unlimited_pagination: false,
                    },
                    'opt-checkout-input-protection': false,
                    oyiso_compliance_popup_enabled: false,
                    'opt-disable-pingback': false,
                    'opt-disable-xmlrpc': false,
                    'opt-disable-file-edit': false,
                    'opt-limit-login': false,
                    'opt-registration-captcha': false,
                    'opt-ban-wp-core-auto-update': false,
                    'opt-ban-wp-plugin-auto-update': false,
                    'opt-ban-wp-theme-auto-update': false,
                    'opt-editor-post': 'block',
                    'opt-editor-page': 'block',
                    oyiso_content_view_metrics_options: {
                        oyiso_content_view_metrics_post_show_column: false,
                        oyiso_content_view_metrics_product_show_column: false,
                        oyiso_content_view_metrics_page_show_column: false,
                    },
                    'opt-elementor-widgets': false,
                    oyiso_seopress_remove_archive_links: false,
                    agent_enabled: false,
                },
            },
        },
        extraMenu: [
            { id: 'ai-agent', title: 'AI 助手', pages: [{ id: 'ai-agent/agent-model', title: '模型配置' }] },
        ],
        extraSections: '<section class="oyiso-settings-section" data-section-id="ai-agent/agent-model" hidden><div class="oyiso-settings-block"></div></section>',
    });
    await settle();

    const dialog = f.document.querySelector('.oyiso-welcome-root');
    assert.ok(dialog, 'fresh site should auto-open full-screen welcome dialog');
    assert.ok(f.document.body.classList.contains('oyiso-welcome-open'));

    // Ctrl+K must be suppressed while welcome overlay is active
    f.window.dispatchEvent(new f.window.KeyboardEvent('keydown', { key: 'k', ctrlKey: true, bubbles: true }));
    await settle();
    assert.equal(f.document.querySelector('.oyiso-search-dialog'), null, 'command palette must not open behind welcome dialog');

    // Advance to Step 2
    const startBtn = [...dialog.querySelectorAll('button')].find(btn => btn.textContent.includes('开始快速配置'));
    assert.ok(startBtn, 'Step 1 should render primary quick-setup button');
    startBtn.click();
    await settle();

    const commercePreset = [...dialog.querySelectorAll('.oyiso-welcome-preset')].find(btn => btn.textContent.trim() === '电商推荐');
    assert.equal(commercePreset?.getAttribute('data-active'), 'true', 'fresh WC site should default to 电商推荐 preset');

    // Toggle AI 助手 and 启用橘子编辑器 rows once by clicking the row title
    const aiRow = [...dialog.querySelectorAll('.oyiso-welcome-item')].find(row => row.textContent.includes('AI 助手'));
    assert.ok(aiRow);
    assert.equal(aiRow.getAttribute('data-enabled'), null);
    aiRow.querySelector('.oyiso-welcome-item-title').click();
    await settle();
    assert.equal(aiRow.getAttribute('data-enabled'), 'true', 'clicking row title should cleanly toggle AI 助手 on once');
    assert.ok(aiRow.textContent.includes('后续配置模型'), 'enabling AI 助手 without providers should hint model configuration');

    const editorRow = [...dialog.querySelectorAll('.oyiso-welcome-item')].find(row => row.textContent.includes('启用橘子编辑器'));
    assert.ok(editorRow);
    editorRow.querySelector('.oyiso-welcome-item-title').click();
    await settle();
    assert.equal(editorRow.getAttribute('data-enabled'), 'true');

    // Toggle newly added optional items (variation split, compliance popup, conditional Elementor & SEOPress)
    for (const label of ['变体拆分', '网站合规弹窗', 'Elementor 小部件', 'SEOPress 站点地图归档去重']) {
        const row = [...dialog.querySelectorAll('.oyiso-welcome-item')].find(item => item.textContent.includes(label));
        assert.ok(row, `${label} should render in onboarding setup`);
        assert.equal(row.getAttribute('data-enabled'), null, `${label} should default off in preset`);
        row.querySelector('.oyiso-welcome-item-title').click();
        await settle();
        assert.equal(row.getAttribute('data-enabled'), 'true');
    }

    const requests = [];
    f.window.fetch = async (_url, init) => {
        const params = new URLSearchParams(String(init?.body || ''));
        requests.push({
            operation: params.get('operation'),
            settings: JSON.parse(params.get('settings') || '{}'),
        });
        return {
            ok: true,
            status: 200,
            async json() {
                return {
                    success: true,
                    data: {
                        notice: '初始配置已保存',
                        errors: {},
                        options: {
                            agent_enabled: '1',
                            oyiso_wc_variation_swatches_enabled: '1',
                        },
                        overview: { labels: { 'ai-agent/agent-model': '已启用' }, badges: {}, alerts: [] },
                        onboarding: { completed: true, shouldShow: false, hasWooCommerce: true, hasAgentProviders: false, current: { agent_enabled: true } },
                    },
                };
            },
        };
    };

    const saveBtn = [...dialog.querySelectorAll('button')].find(btn => btn.textContent.includes('保存并进入设置'));
    assert.ok(saveBtn);
    saveBtn.click();
    await settle(260);

    assert.equal(requests.length, 1);
    assert.equal(requests[0].operation, 'complete_onboarding');
    assert.equal(requests[0].settings.oyiso_wc_variation_swatches_enabled, '1');
    assert.equal(requests[0].settings.oyiso_wc_post_product_cards_enabled, '1');
    assert.equal(requests[0].settings.oyiso_wc_variation_split_enabled, '1');
    assert.equal(requests[0].settings.oyiso_compliance_popup_enabled, '1');
    assert.equal(requests[0].settings['opt-registration-captcha'], '1');
    assert.equal(requests[0].settings['opt-editor-post'], 'oyiso');
    assert.equal(requests[0].settings['opt-editor-page'], 'oyiso');
    assert.equal(requests[0].settings['opt-elementor-widgets'], '1');
    assert.equal(requests[0].settings.oyiso_seopress_remove_archive_links, '1');
    assert.equal(requests[0].settings.agent_enabled, '1');
    assert.equal(requests[0].settings['opt-disable-pingback'], '1');
    assert.equal(f.document.querySelector('.oyiso-welcome-root'), null, 'welcome overlay should unmount after saving');

    // Toast action should jump to AI model configuration
    const toastAction = [...f.document.querySelectorAll('button')].find(btn => btn.textContent.includes('配置 AI 模型'));
    assert.ok(toastAction, 'toast should include 1-click button to configure AI model');
    toastAction.click();
    await settle();
    assert.equal(f.document.querySelector('[data-section-id="ai-agent/agent-model"]').hidden, false);
});

test('welcome onboarding stays hidden on configured existing sites and can be reopened from overview without overwriting untouched options', async t => {
    const f = createFixture(t, {
        extraSections: '<section class="oyiso-settings-section" data-section-id="overview" hidden></section>',
        extraSchema: {
            onboarding: {
                completed: true,
                shouldShow: false,
                hasWooCommerce: true,
                hasAgentProviders: true,
                current: {
                    'opt-disable-pingback': true,
                    'opt-disable-xmlrpc': false,
                    'opt-disable-file-edit': false,
                },
            },
        },
    });
    await settle();

    assert.equal(f.document.querySelector('.oyiso-welcome-root'), null, 'configured existing site must not auto-show welcome page');

    let fetchCalls = 0;
    f.window.fetch = async () => {
        fetchCalls++;
        throw new Error('should not fetch when closing reopened welcome page without changes');
    };

    const reopenBtn = [...f.document.querySelectorAll('.oyiso-overview-action')].find(btn => btn.textContent.includes('快速引导'));
    assert.ok(reopenBtn, 'overview should provide 快速引导 button');
    reopenBtn.click();
    await settle();

    const dialog = f.document.querySelector('.oyiso-welcome-root');
    assert.ok(dialog, 'clicking 快速引导 should open welcome overlay');

    const startBtn = [...dialog.querySelectorAll('button')].find(btn => btn.textContent.includes('开始快速配置'));
    startBtn.click();
    await settle();

    const securityRow = [...dialog.querySelectorAll('.oyiso-welcome-item')].find(row => row.textContent.includes('基础安全加固'));
    assert.ok(securityRow && securityRow.textContent.includes('部分开启'), 'partially enabled composite group should display 部分开启 badge');
    const quickOpRow = [...dialog.querySelectorAll('.oyiso-welcome-item')].find(row => row.textContent.includes('变体快捷运维'));
    assert.ok(quickOpRow && quickOpRow.textContent.includes('批量工具'), '变体快捷运维 description should reference 批量工具');
    assert.equal(
        [...dialog.querySelectorAll('.oyiso-welcome-item')].some(row => row.textContent.includes('Elementor 小部件')),
        true,
        'Elementor row should stay visible even when Elementor is not detected'
    );
    assert.equal(
        [...dialog.querySelectorAll('.oyiso-welcome-item')].some(row => row.textContent.includes('SEOPress 站点地图归档去重')),
        true,
        'SEOPress row should stay visible even when SEOPress is not detected'
    );

    const returnBtn = [...dialog.querySelectorAll('button')].find(btn => btn.textContent.includes('返回设置页'));
    assert.ok(returnBtn, 'unchanged reopened setup should show 返回设置页');
    returnBtn.click();
    await settle(260);

    assert.equal(fetchCalls, 0, 'closing reopened welcome page with no edits must not send save requests');
    assert.equal(f.document.querySelector('.oyiso-welcome-root'), null);
});

test('skipping fresh welcome onboarding persists completion with empty settings payload', async t => {
    const f = createFixture(t, {
        extraSchema: {
            onboarding: {
                completed: false,
                shouldShow: true,
                hasWooCommerce: false,
                hasAgentProviders: false,
                current: {},
            },
        },
    });
    await settle();

    const requests = [];
    f.window.fetch = async (_url, init) => {
        const params = new URLSearchParams(String(init?.body || ''));
        requests.push({
            operation: params.get('operation'),
            settings: JSON.parse(params.get('settings') || '{}'),
        });
        return {
            ok: true,
            status: 200,
            async json() {
                return {
                    success: true,
                    data: {
                        notice: '已完成欢迎引导',
                        errors: {},
                        onboarding: { completed: true, shouldShow: false, hasWooCommerce: false, hasAgentProviders: false, current: {} },
                    },
                };
            },
        };
    };

    const dialog = f.document.querySelector('.oyiso-welcome-root');
    assert.ok(dialog);
    const startBtn = [...dialog.querySelectorAll('button')].find(btn => btn.textContent.includes('开始快速配置'));
    assert.ok(startBtn);
    startBtn.click();
    await settle();
    assert.equal(
        [...dialog.querySelectorAll('.oyiso-welcome-group-title')].some(el => el.textContent.includes('店铺效率')),
        true,
        '店铺效率 group should remain visible even when WooCommerce is inactive'
    );
    const swatchRow = [...dialog.querySelectorAll('.oyiso-welcome-item')].find(row => row.textContent.includes('变体色块与选规格'));
    assert.ok(swatchRow && swatchRow.getAttribute('data-enabled') === null, 'non-WC preset should leave WC toggles visible yet unchecked by default');
    const backBtn = [...dialog.querySelectorAll('button')].find(btn => btn.textContent.includes('上一步'));
    backBtn.click();
    await settle();
    const skipBtn = [...dialog.querySelectorAll('.oyiso-welcome-hero-actions button')].find(btn => btn.textContent.includes('跳过设置'));
    assert.ok(skipBtn);
    assert.ok(skipBtn.querySelector('svg'), 'content skip button should include icon');
    const topSkip = dialog.querySelector('.oyiso-welcome-skip-top');
    assert.ok(topSkip && topSkip.textContent.includes('跳过设置') && topSkip.querySelector('svg'), 'top-right skip button should show 跳过设置 with icon');
    skipBtn.click();
    await settle(260);

    assert.equal(requests.length, 1);
    assert.equal(requests[0].operation, 'complete_onboarding');
    assert.deepEqual(requests[0].settings, {});
    assert.equal(f.document.querySelector('.oyiso-welcome-root'), null);
});

test('upgraded 1.x site triggers 2.x welcome onboarding, echoes existing switches without auto-applying preset, and only submits touched toggles', async t => {
    const f = createFixture(t, {
        extraSchema: {
            onboarding: {
                completed: false,
                shouldShow: true,
                hasExistingConfig: true,
                hasWooCommerce: true,
                hasAgentProviders: false,
                current: {
                    'opt-disable-pingback': true,
                    'opt-disable-xmlrpc': false,
                    'opt-disable-file-edit': false,
                    'opt-limit-login': true,
                },
            },
        },
    });
    await settle();

    const dialog = f.document.querySelector('.oyiso-welcome-root');
    assert.ok(dialog, 'upgraded 1.x site should auto-show 2.x welcome onboarding');

    const startBtn = [...dialog.querySelectorAll('button')].find(btn => btn.textContent.includes('开始快速配置'));
    startBtn.click();
    await settle();

    const commercePreset = [...dialog.querySelectorAll('.oyiso-welcome-preset')].find(btn => btn.textContent.trim() === '电商推荐');
    assert.equal(commercePreset?.getAttribute('data-active'), null, 'upgraded site must not auto-apply default recommended preset');

    const securityRow = [...dialog.querySelectorAll('.oyiso-welcome-item')].find(row => row.textContent.includes('基础安全加固'));
    assert.ok(securityRow && securityRow.textContent.includes('部分开启'), 'existing partial composite option should echo 部分开启');

    const loginLimitRow = [...dialog.querySelectorAll('.oyiso-welcome-item')].find(row => row.textContent.includes('登录尝试限制'));
    assert.equal(loginLimitRow?.getAttribute('data-enabled'), 'true', 'existing enabled option should echo on');

    const swatchRow = [...dialog.querySelectorAll('.oyiso-welcome-item')].find(row => row.textContent.includes('变体色块与选规格'));
    assert.equal(swatchRow?.getAttribute('data-enabled'), null, 'new 2.x feature should remain off until toggled');

    const keepBtn = [...dialog.querySelectorAll('button')].find(btn => btn.textContent.includes('保留当前配置并进入'));
    assert.ok(keepBtn, 'unchanged upgraded onboarding should show 保留当前配置并进入');

    // Toggle only one new 2.x feature
    swatchRow.querySelector('.oyiso-welcome-item-title').click();
    await settle();
    assert.equal(swatchRow.getAttribute('data-enabled'), 'true');

    const requests = [];
    f.window.fetch = async (_url, init) => {
        const params = new URLSearchParams(String(init?.body || ''));
        requests.push({
            operation: params.get('operation'),
            settings: JSON.parse(params.get('settings') || '{}'),
        });
        return {
            ok: true,
            status: 200,
            async json() {
                return {
                    success: true,
                    data: {
                        notice: '初始配置已保存',
                        errors: {},
                        options: { oyiso_wc_variation_swatches_enabled: '1' },
                        onboarding: { completed: true, shouldShow: false, hasExistingConfig: true, hasWooCommerce: true, hasAgentProviders: false, current: {} },
                    },
                };
            },
        };
    };

    const saveBtn = [...dialog.querySelectorAll('button')].find(btn => btn.textContent.includes('保存并进入设置'));
    assert.ok(saveBtn);
    saveBtn.click();
    await settle(260);

    assert.equal(requests.length, 1);
    assert.equal(requests[0].operation, 'complete_onboarding');
    assert.deepEqual(requests[0].settings, { oyiso_wc_variation_swatches_enabled: '1' }, 'only the newly toggled feature must be sent');
    assert.equal(f.document.querySelector('.oyiso-welcome-root'), null);
});

test('overview renders WooCommerce store sales card, switches periods, refreshes data, and displays plugin group statuses', async t => {
    const f = createFixture(t, {
        extraMenu: [
            {
                id: 'plugin',
                title: '插件管理',
                pages: [
                    { id: 'rest-api', title: 'REST API' },
                    { id: 'mcp-server', title: 'MCP 服务' },
                ],
            },
        ],
        extraSections: '<section class="oyiso-settings-section" data-section-id="overview" hidden></section><section class="oyiso-settings-section" data-section-id="rest-api" hidden></section><section class="oyiso-settings-section" data-section-id="mcp-server" hidden></section>',
        extraSchema: {
            overview: {
                badges: {
                    'rest-api': { label: '已启用', tone: 'success' },
                    'mcp-server': { label: '未启用', tone: 'neutral' },
                },
                alerts: [],
                store: {
                    currency: 'PLN',
                    updatedAt: '15:20',
                    periods: {
                        today: { revenue: 178, revenueFormatted: '178,00 zł', orders: 2, aovFormatted: '89,00 zł', deltaPct: 12.5, deltaDirection: 'up', compareLabel: '较昨日' },
                        days7: { revenue: 1250, revenueFormatted: '1 250,00 zł', orders: 14, aovFormatted: '89,29 zł', deltaPct: -4.2, deltaDirection: 'down', compareLabel: '较前 7 天' },
                        month: { revenue: 4900, revenueFormatted: '4 900,00 zł', orders: 52, aovFormatted: '94,23 zł', deltaPct: 18.0, deltaDirection: 'up', compareLabel: '较上月' },
                    },
                    daily7: [
                        { date: '2026-12-03', label: '12/03', revenue: 120, revenueFormatted: '120,00 zł', orders: 1 },
                        { date: '2026-12-09', label: '12/09', revenue: 178, revenueFormatted: '178,00 zł', orders: 2 },
                    ],
                    queue: { processing: 3, onHold: 1, pending: 0, actionable: 4 },
                    catalog: { published: 42, outOfStock: 2, lowStock: 1 },
                    links: {
                        orders: 'http://vape.local/wp-admin/admin.php?page=wc-orders',
                        processing: 'http://vape.local/wp-admin/admin.php?page=wc-orders&status=wc-processing',
                        analytics: 'http://vape.local/wp-admin/admin.php?page=wc-admin&path=/analytics/overview',
                        products: 'http://vape.local/wp-admin/edit.php?post_type=product',
                        outOfStock: 'http://vape.local/wp-admin/edit.php?post_type=product&stock_status=outofstock',
                    },
                },
            },
        },
    });
    await settle();

    const storeCard = f.document.querySelector('[data-oyiso-store-overview]');
    assert.ok(storeCard, 'store sales card should render when overview.store is present');
    assert.ok(storeCard.querySelector('[data-metric="revenue"]').textContent.includes('178,00 zł'));
    assert.ok(storeCard.querySelector('[data-metric="queue"]').textContent.includes('4'));
    assert.ok(storeCard.querySelector('[data-metric="catalog"]').textContent.includes('低库存 1'), 'only quantity-managed low stock warns; sold-out items do not');
    assert.equal(storeCard.querySelector('[data-metric="catalog"]').textContent.includes('缺货'), false, 'sold-out count is not shown as stock alert');

    // Switch period to 7天 via unified header segmented control
    const days7Btn = [...storeCard.querySelectorAll('.oyiso-store-card-head [role="tab"]')].find(btn => btn.textContent.trim() === '7天');
    assert.ok(days7Btn);
    days7Btn.click();
    await settle();
    assert.ok(storeCard.querySelector('[data-metric="revenue"]').textContent.includes('1 250,00 zł'));
    assert.ok(storeCard.querySelector('[data-metric="orders"]').textContent.includes('14'));

    // Plugin group wide card renders REST API & MCP badges
    const pluginCard = f.document.querySelector('[data-overview-group="plugin"]');
    assert.ok(pluginCard, 'plugin management wide card should render in overview grid');
    assert.ok(pluginCard.textContent.includes('REST API') && pluginCard.textContent.includes('MCP 服务'));

    // Refresh button fetches fresh overview via refresh_overview operation
    let refreshOp = '';
    f.window.fetch = async (_url, init) => {
        const params = new URLSearchParams(String(init?.body || ''));
        refreshOp = params.get('operation');
        return {
            ok: true,
            status: 200,
            async json() {
                return {
                    success: true,
                    data: {
                        overview: {
                            badges: { 'rest-api': { label: '已启用', tone: 'success' }, 'mcp-server': { label: '已启用', tone: 'success' } },
                            alerts: [],
                            store: {
                                currency: 'PLN',
                                updatedAt: '15:28',
                                periods: {
                                    today: { revenue: 267, revenueFormatted: '267,00 zł', orders: 3, aovFormatted: '89,00 zł', deltaPct: 50, deltaDirection: 'up', compareLabel: '较昨日' },
                                    days7: { revenue: 1339, revenueFormatted: '1 339,00 zł', orders: 15, aovFormatted: '89,27 zł', deltaPct: 5, deltaDirection: 'up', compareLabel: '较前 7 天' },
                                    month: { revenue: 4989, revenueFormatted: '4 989,00 zł', orders: 53, aovFormatted: '94,13 zł', deltaPct: 20, deltaDirection: 'up', compareLabel: '较上月' },
                                },
                                daily7: [],
                                queue: { processing: 2, onHold: 0, pending: 0, actionable: 2 },
                                catalog: { published: 42, outOfStock: 0, lowStock: 0 },
                                links: {},
                            },
                        },
                    },
                };
            },
        };
    };

    storeCard.querySelector('.oyiso-store-refresh').click();
    await settle();
    assert.equal(refreshOp, 'refresh_overview');
    assert.ok(storeCard.querySelector('[data-metric="revenue"]').textContent.includes('1 339,00 zł'));
    assert.ok(storeCard.textContent.includes('15:28'));
});

test('overview renders product and post insight cards alongside 3-column sales metrics', async t => {
    const f = createFixture(t, {
        extraSections: '<section class="oyiso-settings-section" data-section-id="overview" hidden></section>',
        extraSchema: {
            menu: [
                {
                    id: 'shop',
                    title: '店铺管理',
                    pages: [{ id: 'shop/storefront-display', title: '前台展示' }],
                },
            ],
            overview: {
                badges: {},
                alerts: [],
                store: {
                    currency: 'PLN',
                    updatedAt: '12:07',
                    periods: {
                        today: { revenue: 0, revenueFormatted: '0,00 zł', orders: 0, aovFormatted: '-', deltaPct: null, deltaDirection: 'flat', compareLabel: '较昨日' },
                        days7: { revenue: 120, revenueFormatted: '120,00 zł', orders: 2, aovFormatted: '60,00 zł', deltaPct: 10, deltaDirection: 'up', compareLabel: '较前 7 天' },
                        month: { revenue: 500, revenueFormatted: '500,00 zł', orders: 8, aovFormatted: '62,50 zł', deltaPct: 5, deltaDirection: 'up', compareLabel: '较上月' },
                    },
                    daily7: [],
                    queue: { processing: 0, onHold: 3, pending: 0, actionable: 3 },
                    catalog: { published: 5, outOfStock: 1, lowStock: 2 },
                    links: { orders: '#orders' },
                },
                products: {
                    published: 5,
                    draft: 2,
                    pending: 0,
                    private: 0,
                    recent7d: 1,
                    outOfStock: 1,
                    lowStock: 2,
                    managedStock: 6,
                    lowStockVariations: 1,
                    lowThreshold: 3,
                    onBackorder: 0,
                    onSale: 3,
                    stockAlerts: 2,
                    viewsEnabled: true,
                    viewsTotal: 1280,
                    viewsTotalFormatted: '1,280',
                    views7d: 96,
                    views7dFormatted: '96',
                    links: { all: '#all-products', published: '#pub-products', outOfStock: '#oos', lowStock: '#low', views: '#prod-views' },
                },
                posts: {
                    updatedAt: '12:07',
                    published: 14,
                    draft: 3,
                    pending: 0,
                    scheduled: 2,
                    recent7d: 2,
                    recent30d: 5,
                    latestPublished: {
                        id: 101,
                        title: '新品指南：如何选择口感',
                        date: '12-10 14:20',
                        dateFull: '2026-12-10 14:20',
                        url: '#edit-post-101',
                    },
                    latestScheduled: {
                        id: 102,
                        title: '圣诞季促销预告',
                        date: '12-18 09:00',
                        dateFull: '2026-12-18 09:00',
                        url: '#edit-post-102',
                    },
                    pendingComments: 4,
                    commentsDisabled: false,
                    viewsEnabled: true,
                    viewsTotal: 12500,
                    viewsTotalFormatted: '1.25万',
                    views7d: 420,
                    views7dFormatted: '420',
                    links: { all: '#all-posts', published: '#pub-posts', scheduled: '#scheduled-posts', comments: '#comments', views: '#post-views' },
                },
                pages: {
                    updatedAt: '12:07',
                    published: 7,
                    draft: 2,
                    pending: 0,
                    scheduled: 0,
                    latestPublished: {
                        id: 201,
                        title: '关于我们',
                        date: '12-08 11:00',
                        dateFull: '2026-12-08 11:00',
                        url: '#edit-page-201',
                    },
                    latestDraft: {
                        id: 202,
                        title: '冬季活动落地页',
                        date: '12-09 18:10',
                        dateFull: '2026-12-09 18:10',
                        url: '#edit-page-202',
                    },
                    viewsEnabled: true,
                    viewsTotal: 3420,
                    viewsTotalFormatted: '3,420',
                    views7d: 185,
                    views7dFormatted: '185',
                    links: { all: '#all-pages', published: '#pub-pages', draft: '#draft-pages', scheduled: '#scheduled-pages', views: '#page-views' },
                },
                environment: {
                    items: [
                        { id: 'wordpress', label: 'WordPress', value: 'v7.0', tone: 'neutral', url: '#updates' },
                        { id: 'woocommerce', label: 'WooCommerce', value: 'v9.8.1', tone: 'success', url: '#wc-status' },
                        { id: 'php', label: 'PHP', value: '8.3.12', tone: 'neutral', url: '#site-health' },
                        { id: 'database', label: '数据库', value: 'MySQL 8.0.36', tone: 'neutral', url: '#site-health' },
                        { id: 'theme', label: '当前主题', value: 'Woodmart', tone: 'neutral', url: '#themes' },
                    ],
                },
            },
        },
    });

    f.window.location.hash = '#tab=overview';
    f.window.dispatchEvent(new f.window.Event('hashchange'));
    await settle();
    f.triggerResizeAll();
    await settle();

    // Sales tab renders 3 columns by default (no duplicate catalog tile) with SettingsSegmentedTabs + icons for 销售 / 商品 / 文章 / 页面
    const storeCard = f.document.querySelector('[data-oyiso-store-overview]');
    assert.ok(storeCard);
    assert.equal(storeCard.querySelector('.oyiso-store-metrics').getAttribute('data-columns'), '3');
    assert.equal(storeCard.querySelector('[data-metric="catalog"]'), null);
    assert.ok(storeCard.querySelector('[data-settings-tab-panels="oyiso-overview-data"]'), 'uses shared SettingsSegmentedTabs panel container');
    const productsPanelWrap = storeCard.querySelector('[data-oyiso-products-overview]').closest('[data-settings-tab]');
    const postsPanelWrap = storeCard.querySelector('[data-oyiso-posts-overview]').closest('[data-settings-tab]');
    const pagesPanelWrap = storeCard.querySelector('[data-oyiso-pages-overview]').closest('[data-settings-tab]');
    assert.equal(productsPanelWrap.hidden, true, 'inactive 商品 tab panel starts hidden');
    assert.equal(postsPanelWrap.hidden, true, 'inactive 文章 tab panel starts hidden');
    assert.equal(pagesPanelWrap.hidden, true, 'inactive 页面 tab panel starts hidden');

    // Switch to 商品 tab
    const salesTab = [...storeCard.querySelectorAll('[role="tab"]')].find(btn => btn.textContent.includes('销售'));
    const productsTab = [...storeCard.querySelectorAll('[role="tab"]')].find(btn => btn.textContent.includes('商品'));
    const postsTab = [...storeCard.querySelectorAll('[role="tab"]')].find(btn => btn.textContent.includes('文章'));
    const pagesTab = [...storeCard.querySelectorAll('[role="tab"]')].find(btn => btn.textContent.includes('页面'));
    assert.ok(salesTab?.querySelector('svg') && productsTab?.querySelector('svg') && postsTab?.querySelector('svg') && pagesTab?.querySelector('svg'), 'all four domain tabs render icons');
    productsTab.click();
    await settle();

    assert.equal(productsPanelWrap.hidden, false, 'product panel becomes visible on 商品 tab');
    const productsPanel = storeCard.querySelector('[data-oyiso-products-overview]');
    assert.ok(productsPanel.textContent.includes('低库存 2'), 'stock alert badge reports quantity-managed low stock');
    assert.equal(productsPanel.textContent.includes('缺货'), false, 'sold-out items are excluded from stock warnings');
    assert.ok(productsPanel.querySelector('[data-metric="products-published"]').textContent.includes('5'));
    assert.ok(productsPanel.querySelector('[data-metric="products-published"]').textContent.includes('草稿 2'));
    assert.ok(productsPanel.querySelector('[data-metric="products-stock"]').textContent.includes('2'));
    assert.ok(productsPanel.querySelector('[data-metric="products-stock"]').textContent.includes('含 1 个变体'));
    assert.ok(productsPanel.querySelector('[data-metric="products-views"]').textContent.includes('1,280'));
    assert.ok(productsPanel.querySelector('[data-metric="products-views"]').textContent.includes('+96'));

    // Switch to 文章 tab: 已发布文章 / 计划文章 / 文章浏览 with separate latest entries
    postsTab.click();
    await settle();

    assert.equal(postsPanelWrap.hidden, false, 'post panel becomes visible on 文章 tab');
    const postsPanel = storeCard.querySelector('[data-oyiso-posts-overview]');
    assert.ok(postsPanel.textContent.includes('待审评论 4'));
    assert.ok(postsPanel.querySelector('[data-metric="posts-published"]').textContent.includes('14'));
    assert.ok(postsPanel.querySelector('[data-metric="posts-published"]').textContent.includes('草稿 3'));
    assert.ok(postsPanel.querySelector('[data-latest="posts-published"]').textContent.includes('新品指南：如何选择口感'));
    assert.equal(postsPanel.querySelector('[data-latest="posts-published"]').getAttribute('href'), '#edit-post-101');
    assert.ok(postsPanel.querySelector('[data-metric="posts-scheduled"]').textContent.includes('2'));
    assert.ok(postsPanel.querySelector('[data-latest="posts-scheduled"]').textContent.includes('圣诞季促销预告'));
    assert.equal(postsPanel.querySelector('[data-latest="posts-scheduled"]').getAttribute('href'), '#edit-post-102');
    assert.ok(postsPanel.querySelector('[data-metric="posts-views"]').textContent.includes('1.25万'));
    assert.ok(postsPanel.querySelector('[data-metric="posts-views"]').textContent.includes('+420'));

    // Switch to 页面 tab: 已发布页面 / 草稿页面 / 页面浏览
    pagesTab.click();
    await settle();

    assert.equal(pagesPanelWrap.hidden, false, 'page panel becomes visible on 页面 tab');
    const pagesPanel = storeCard.querySelector('[data-oyiso-pages-overview]');
    assert.ok(pagesPanel.querySelector('[data-metric="pages-published"]').textContent.includes('7'));
    assert.ok(pagesPanel.querySelector('[data-latest="pages-published"]').textContent.includes('关于我们'));
    assert.equal(pagesPanel.querySelector('[data-latest="pages-published"]').getAttribute('href'), '#edit-page-201');
    assert.ok(pagesPanel.querySelector('[data-metric="pages-draft"]').textContent.includes('2'));
    assert.ok(pagesPanel.querySelector('[data-latest="pages-draft"]').textContent.includes('冬季活动落地页'));
    assert.ok(pagesPanel.querySelector('[data-metric="pages-views"]').textContent.includes('3,420'));
    assert.ok(pagesPanel.querySelector('[data-metric="pages-views"]').textContent.includes('+185'));

    // Environment card renders as a standard 1-column card in the 3x2 grid including database
    const envCard = f.document.querySelector('[data-overview-group="environment"]');
    assert.ok(envCard, 'environment card should render in overview grid');
    assert.equal(envCard.classList.contains('oyiso-overview-group-wide'), false);
    assert.ok(envCard.textContent.includes('WordPress') && envCard.textContent.includes('v7.0'));
    assert.ok(envCard.textContent.includes('WooCommerce') && envCard.textContent.includes('v9.8.1'));
    assert.ok(envCard.textContent.includes('数据库') && envCard.textContent.includes('MySQL 8.0.36'));
    assert.ok(envCard.textContent.includes('Woodmart'));
});

test('grouped MultiSelect renders Combobox group labels and preserves selected array inputs', async t => {
    const f = createFixture(t, {
        extraFields: [{
            key: 'oyiso-setting-grouped-multi',
            id: 'copy_fields',
            name: 'oyiso[copy_fields]',
            type: 'select',
            multiple: true,
            title: '同步字段',
            value: ['image', 'sku'],
            options: {
                '媒体与外观': { image: '封面图片', gallery: '父商品图库' },
                '价格与库存': { price: '价格', sku: 'SKU' },
            },
        }],
        extraHtml: `<div class="oyiso-setting" data-setting-id="copy_fields">
            <div class="oyiso-setting-body"><div data-setting-control="oyiso-setting-grouped-multi"></div></div>
        </div>`,
    });
    await settle();

    const trigger = f.document.querySelector('.oyiso-combobox-trigger');
    assert.ok(trigger);
    trigger.click();
    await settle();

    const groupLabels = [...f.document.querySelectorAll('.oyiso-combobox-group-label')].map(el => el.textContent.trim());
    assert.deepEqual(groupLabels, ['媒体与外观', '价格与库存']);
    const hiddenValues = [...f.document.querySelectorAll('input[name="oyiso[copy_fields][]"]')].map(el => el.value);
    assert.deepEqual(hiddenValues, ['image', 'sku']);
});

test('ProductTableRoutesWidget uses icon-only copy/open buttons and toggles copied check state', async t => {
    let copiedText = '';
    const f = createFixture(t, {
        extraFields: [{
            key: 'oyiso-setting-routes',
            type: 'widget',
            widget: 'product-table-routes',
            widget_data: {
                prettyUrl: 'http://vape.local/catalog',
                fallbackUrl: 'http://vape.local/?oyiso_wc_product_table=1',
                homeUrl: 'http://vape.local/',
            },
        }],
        extraHtml: `<div class="oyiso-setting"><div class="oyiso-setting-body"><div data-setting-control="oyiso-setting-routes"></div></div></div>`,
    });
    Object.defineProperty(f.window.navigator, 'clipboard', {
        configurable: true,
        value: { writeText: async text => { copiedText = text; } },
    });
    await settle();

    const rows = [...f.document.querySelectorAll('.oyiso-route-preview-row')];
    assert.equal(rows.length, 2);
    const copyBtn = rows[0].querySelector('button.oyiso-icon-btn');
    const openLink = rows[0].querySelector('a.oyiso-icon-btn');
    assert.ok(copyBtn && openLink, 'both copy and open controls should render as icon-only buttons');
    assert.equal(copyBtn.textContent.trim(), '', 'copy button should be icon-only without text');
    assert.equal(openLink.textContent.trim(), '', 'open link should be icon-only without text');

    copyBtn.click();
    await settle();
    assert.equal(copiedText, 'http://vape.local/catalog');
    assert.ok(copyBtn.classList.contains('is-copied'), 'copy button should show check/copied state after click');
});

test('overview sales charts render shadcn area, ranking, daily product sales, skip redraw on menu switch, and configure auto-refresh', async t => {
    const daily30 = Array.from({ length: 30 }, (_, idx) => {
        const day = idx + 1;
        const label = day <= 20 ? `11/${String(day + 10).padStart(2, '0')}` : `12/${String(day - 20).padStart(2, '0')}`;
        const date = day <= 20 ? `2026-11-${String(day + 10).padStart(2, '0')}` : `2026-12-${String(day - 20).padStart(2, '0')}`;
        const rev = idx >= 23 ? (idx - 22) * 50 : 20;
        return {
            date,
            label,
            revenue: rev,
            revenueFormatted: `${rev.toFixed(2)} zł`,
            orders: idx >= 23 ? 2 : 1,
        };
    });
    const daily7 = daily30.slice(-7);

    const dailyProductsDays7 = daily7.map((d, idx) => ({
        date: d.date,
        label: d.label,
        totalQty: idx === 6 ? 5 : 1,
        p_11: idx === 6 ? 3 : 1,
        p_12: idx === 6 ? 2 : 0,
        items: idx === 6
            ? [
                { key: 'p_11', productId: 11, name: 'Mint Pod Kit', qty: 3, revenueFormatted: '450.00 zł' },
                { key: 'p_12', productId: 12, name: 'Mango Refill', qty: 2, revenueFormatted: '300.00 zł' },
            ]
            : [{ key: 'p_11', productId: 11, name: 'Mint Pod Kit', qty: 1, revenueFormatted: '150.00 zł' }],
    }));

    const dailyProductsDays30 = daily30.map((d, idx) => ({
        date: d.date,
        label: d.label,
        totalQty: idx >= 23 ? 3 : 1,
        p_11: 1,
        p_12: idx >= 23 ? 1 : 0,
        p_13: idx >= 23 ? 1 : 0,
        items: [
            { key: 'p_11', productId: 11, name: 'Mint Pod Kit', qty: 1, revenueFormatted: '150.00 zł' },
            ...(idx >= 23 ? [
                { key: 'p_12', productId: 12, name: 'Mango Refill', qty: 1, revenueFormatted: '120.00 zł' },
                { key: 'p_13', productId: 13, name: 'Ice Grape', qty: 1, revenueFormatted: '100.00 zł' },
            ] : []),
        ],
    }));

    const f = createFixture(t, {
        extraSections: '<section class="oyiso-settings-section" data-section-id="overview" hidden></section><section class="oyiso-settings-section" data-section-id="shop/storefront-display" hidden></section>',
        extraSchema: {
            menu: [
                {
                    id: 'shop',
                    title: '店铺管理',
                    pages: [{ id: 'shop/storefront-display', title: '前台展示' }],
                },
            ],
            overview: {
                badges: {},
                alerts: [],
                store: {
                    currency: 'PLN',
                    currencySymbol: 'zł',
                    currencyPosition: 'right_space',
                    updatedAt: '15:40:00',
                    periods: {
                        today: { revenue: 350, revenueFormatted: '350.00 zł', orders: 2, aovFormatted: '175.00 zł', deltaPct: 16.7, deltaDirection: 'up', compareLabel: '较昨日' },
                        days7: { revenue: 1400, revenueFormatted: '1,400.00 zł', orders: 14, aovFormatted: '100.00 zł', deltaPct: 12, deltaDirection: 'up', compareLabel: '较前 7 天' },
                        month: { revenue: 1860, revenueFormatted: '1,860.00 zł', orders: 37, aovFormatted: '50.27 zł', deltaPct: 8, deltaDirection: 'up', compareLabel: '较上月' },
                    },
                    daily7,
                    daily30,
                    topProducts: {
                        days7: [
                            { key: 'p_11', productId: 11, name: 'Mint Pod Kit', qty: 6, revenue: 900, revenueFormatted: '900.00 zł', url: '#edit-11' },
                            { key: 'p_12', productId: 12, name: 'Mango Refill', qty: 3, revenue: 500, revenueFormatted: '500.00 zł', url: '#edit-12' },
                        ],
                        days30: [
                            { key: 'p_11', productId: 11, name: 'Mint Pod Kit', qty: 20, revenue: 3000, revenueFormatted: '3,000.00 zł', url: '#edit-11' },
                            { key: 'p_12', productId: 12, name: 'Mango Refill', qty: 14, revenue: 1600, revenueFormatted: '1,600.00 zł', url: '#edit-12' },
                            { key: 'p_13', productId: 13, name: 'Ice Grape', qty: 8, revenue: 800, revenueFormatted: '800.00 zł', url: '#edit-13' },
                        ],
                        totalQty7: 9,
                        totalQty30: 42,
                    },
                    dailyProducts: {
                        days7: {
                            series: [
                                { key: 'p_11', productId: 11, name: 'Mint Pod Kit', totalQty: 6, url: '#edit-11' },
                                { key: 'p_12', productId: 12, name: 'Mango Refill', totalQty: 3, url: '#edit-12' },
                            ],
                            days: dailyProductsDays7,
                        },
                        days30: {
                            series: [
                                { key: 'p_11', productId: 11, name: 'Mint Pod Kit', totalQty: 20, url: '#edit-11' },
                                { key: 'p_12', productId: 12, name: 'Mango Refill', totalQty: 14, url: '#edit-12' },
                                { key: 'p_13', productId: 13, name: 'Ice Grape', totalQty: 8, url: '#edit-13' },
                            ],
                            days: dailyProductsDays30,
                        },
                    },
                    analytics: {
                        today: {
                            rangeSpan: '今日 · 2026-12-10',
                            cumulative: false,
                            points: [
                                { key: '2026-12-10 09', date: '2026-12-10 09:00 – 09:59', label: '09:00', revenue: 150, revenueFormatted: '150.00 zł', orders: 1 },
                                { key: '2026-12-10 14', date: '2026-12-10 14:00 – 14:59', label: '14:00', revenue: 200, revenueFormatted: '200.00 zł', orders: 1 },
                            ],
                            totalRevenue: 350,
                            totalRevenueFormatted: '350.00 zł',
                            totalOrders: 2,
                            aovFormatted: '175.00 zł',
                            totalQty: 3,
                            period: { revenue: 350, revenueFormatted: '350.00 zł', orders: 2, aovFormatted: '175.00 zł', deltaPct: 16.7, deltaDirection: 'up', compareLabel: '较昨日' },
                            topProducts: [
                                { key: 'p_11', productId: 11, name: 'Mint Pod Kit', qty: 3, sharePct: 100, revenue: 350, revenueFormatted: '350.00 zł', url: '#edit-11' },
                            ],
                            productSeries: [
                                { key: 'p_11', productId: 11, name: 'Mint Pod Kit', totalQty: 3, url: '#edit-11' },
                            ],
                            productBuckets: [
                                { key: '2026-12-10 09', date: '2026-12-10 09:00 – 09:59', label: '09:00', totalQty: 1, p_11: 1, items: [] },
                                { key: '2026-12-10 14', date: '2026-12-10 14:00 – 14:59', label: '14:00', totalQty: 2, p_11: 2, items: [] },
                            ],
                        },
                        days7: {
                            rangeSpan: '12/04 – 12/10',
                            cumulative: false,
                            points: daily7,
                            totalRevenue: 1400,
                            totalRevenueFormatted: '1,400.00 zł',
                            totalOrders: 14,
                            aovFormatted: '100.00 zł',
                            totalQty: 9,
                            period: { revenue: 1400, revenueFormatted: '1,400.00 zł', orders: 14, aovFormatted: '100.00 zł', deltaPct: 12, deltaDirection: 'up', compareLabel: '较前 7 天' },
                            topProducts: [
                                { key: 'p_11', productId: 11, name: 'Mint Pod Kit', qty: 6, sharePct: 66.7, revenue: 900, revenueFormatted: '900.00 zł', url: '#edit-11' },
                                { key: 'p_12', productId: 12, name: 'Mango Refill', qty: 3, sharePct: 33.3, revenue: 500, revenueFormatted: '500.00 zł', url: '#edit-12' },
                            ],
                            productSeries: [
                                { key: 'p_11', productId: 11, name: 'Mint Pod Kit', totalQty: 6, url: '#edit-11' },
                                { key: 'p_12', productId: 12, name: 'Mango Refill', totalQty: 3, url: '#edit-12' },
                            ],
                            productBuckets: dailyProductsDays7,
                        },
                        days30: {
                            rangeSpan: '11/11 – 12/10',
                            cumulative: false,
                            points: daily30,
                            totalRevenue: 1860,
                            totalRevenueFormatted: '1,860.00 zł',
                            totalOrders: 37,
                            totalQty: 42,
                            topProducts: [
                                { key: 'p_11', productId: 11, name: 'Mint Pod Kit', qty: 20, sharePct: 47.6, revenue: 3000, revenueFormatted: '3,000.00 zł', url: '#edit-11' },
                                { key: 'p_12', productId: 12, name: 'Mango Refill', qty: 14, sharePct: 33.3, revenue: 1600, revenueFormatted: '1,600.00 zł', url: '#edit-12' },
                                { key: 'p_13', productId: 13, name: 'Ice Grape', qty: 8, sharePct: 19.0, revenue: 800, revenueFormatted: '800.00 zł', url: '#edit-13' },
                            ],
                            productSeries: [
                                { key: 'p_11', productId: 11, name: 'Mint Pod Kit', totalQty: 20, url: '#edit-11' },
                                { key: 'p_12', productId: 12, name: 'Mango Refill', totalQty: 14, url: '#edit-12' },
                                { key: 'p_13', productId: 13, name: 'Ice Grape', totalQty: 8, url: '#edit-13' },
                            ],
                            productBuckets: dailyProductsDays30,
                        },
                        weeks12: {
                            rangeSpan: '近 12 周 · 09/21 – 12/07',
                            cumulative: false,
                            points: [
                                { key: '2026-11-30', date: '2026-11-30 ~ 12-06', label: '11/30', revenue: 2100, revenueFormatted: '2,100.00 zł', orders: 18 },
                                { key: '2026-12-07', date: '2026-12-07 ~ 12-13', label: '12/07', revenue: 1400, revenueFormatted: '1,400.00 zł', orders: 14 },
                            ],
                            totalRevenue: 3500,
                            totalRevenueFormatted: '3,500.00 zł',
                            totalOrders: 32,
                            totalQty: 88,
                            topProducts: [
                                { key: 'p_11', productId: 11, name: 'Mint Pod Kit', qty: 50, sharePct: 56.8, revenue: 2200, revenueFormatted: '2,200.00 zł', url: '#edit-11' },
                                { key: 'p_12', productId: 12, name: 'Mango Refill', qty: 38, sharePct: 43.2, revenue: 1300, revenueFormatted: '1,300.00 zł', url: '#edit-12' },
                            ],
                            productSeries: [
                                { key: 'p_11', productId: 11, name: 'Mint Pod Kit', totalQty: 50, url: '#edit-11' },
                                { key: 'p_12', productId: 12, name: 'Mango Refill', totalQty: 38, url: '#edit-12' },
                            ],
                            productBuckets: [
                                { key: '2026-11-30', date: '2026-11-30 ~ 12-06', label: '11/30', totalQty: 52, p_11: 30, p_12: 22, items: [] },
                                { key: '2026-12-07', date: '2026-12-07 ~ 12-13', label: '12/07', totalQty: 36, p_11: 20, p_12: 16, items: [] },
                            ],
                        },
                        months12: {
                            rangeSpan: '近 12 个月 · 2026-01 – 2026-12',
                            cumulative: false,
                            points: [
                                { key: '2026-11', date: '2026年11月', label: '11月', revenue: 8000, revenueFormatted: '8,000.00 zł', orders: 70 },
                                { key: '2026-12', date: '2026年12月', label: '12月', revenue: 4000, revenueFormatted: '4,000.00 zł', orders: 35 },
                            ],
                            totalRevenue: 12000,
                            totalRevenueFormatted: '12,000.00 zł',
                            totalOrders: 105,
                            totalQty: 260,
                            topProducts: [
                                { key: 'p_11', productId: 11, name: 'Mint Pod Kit', qty: 160, sharePct: 61.5, revenue: 8000, revenueFormatted: '8,000.00 zł', url: '#edit-11' },
                            ],
                            productSeries: [
                                { key: 'p_11', productId: 11, name: 'Mint Pod Kit', totalQty: 160, url: '#edit-11' },
                            ],
                            productBuckets: [
                                { key: '2026-11', date: '2026年11月', label: '11月', totalQty: 170, p_11: 110, items: [] },
                                { key: '2026-12', date: '2026年12月', label: '12月', totalQty: 90, p_11: 50, items: [] },
                            ],
                        },
                        yearly: {
                            rangeSpan: '历年 · 2024 – 2026',
                            cumulative: false,
                            points: [
                                { key: '2024', date: '2024 年', label: '2024年', revenue: 20000, revenueFormatted: '20,000.00 zł', orders: 200 },
                                { key: '2025', date: '2025 年', label: '2025年', revenue: 35000, revenueFormatted: '35,000.00 zł', orders: 340 },
                                { key: '2026', date: '2026 年', label: '2026年', revenue: 45000, revenueFormatted: '45,000.00 zł', orders: 420 },
                            ],
                            totalRevenue: 100000,
                            totalRevenueFormatted: '100,000.00 zł',
                            totalOrders: 960,
                            totalQty: 2400,
                            topProducts: [
                                { key: 'p_11', productId: 11, name: 'Mint Pod Kit', qty: 1500, sharePct: 62.5, revenue: 60000, revenueFormatted: '60,000.00 zł', url: '#edit-11' },
                            ],
                            productSeries: [
                                { key: 'p_11', productId: 11, name: 'Mint Pod Kit', totalQty: 1500, url: '#edit-11' },
                            ],
                            productBuckets: [
                                { key: '2024', date: '2024 年', label: '2024年', totalQty: 500, p_11: 300, items: [] },
                                { key: '2025', date: '2025 年', label: '2025年', totalQty: 900, p_11: 550, items: [] },
                                { key: '2026', date: '2026 年', label: '2026年', totalQty: 1000, p_11: 650, items: [] },
                            ],
                        },
                        all: {
                            rangeSpan: '全部历史累计 · 2024 至今',
                            cumulative: true,
                            points: [
                                { key: '2024', date: '2024 年', label: '2024年', revenue: 20000, revenueFormatted: '20,000.00 zł', orders: 200, periodRevenueFormatted: '20,000.00 zł', periodOrders: 200 },
                                { key: '2025', date: '2025 年', label: '2025年', revenue: 55000, revenueFormatted: '55,000.00 zł', orders: 540, periodRevenueFormatted: '35,000.00 zł', periodOrders: 340 },
                                { key: '2026', date: '2026 年', label: '2026年', revenue: 100000, revenueFormatted: '100,000.00 zł', orders: 960, periodRevenueFormatted: '45,000.00 zł', periodOrders: 420 },
                            ],
                            totalRevenue: 100000,
                            totalRevenueFormatted: '100,000.00 zł',
                            totalOrders: 960,
                            totalQty: 2400,
                            topProducts: [
                                { key: 'p_11', productId: 11, name: 'Mint Pod Kit', qty: 1500, sharePct: 62.5, revenue: 60000, revenueFormatted: '60,000.00 zł', url: '#edit-11' },
                            ],
                            productSeries: [
                                { key: 'p_11', productId: 11, name: 'Mint Pod Kit', totalQty: 1500, revenueFormatted: '60,000.00 zł', url: '#edit-11' },
                            ],
                            productBuckets: [
                                { key: '2024', date: '2024 年', label: '2024年', totalQty: 500, p_11: 300, items: [] },
                                { key: '2025', date: '2025 年', label: '2025年', totalQty: 1400, p_11: 850, items: [] },
                                { key: '2026', date: '2026 年', label: '2026年', totalQty: 2400, p_11: 1500, items: [] },
                            ],
                        },
                    },
                    queue: { processing: 1, onHold: 0, pending: 0, actionable: 1 },
                    catalog: { published: 5, outOfStock: 0, lowStock: 0 },
                    links: { orders: '#orders' },
                },
            },
        },
    });

    Object.defineProperty(f.window.HTMLElement.prototype, 'clientWidth', {
        configurable: true,
        get() {
            if (!this.classList?.contains('oyiso-chart')) return 0;
            return this.closest('[hidden]') ? 0 : 540;
        },
    });
    Object.defineProperty(f.window.HTMLElement.prototype, 'clientHeight', {
        configurable: true,
        get() {
            if (!this.classList?.contains('oyiso-chart')) return 0;
            return this.closest('[hidden]') ? 0 : 224;
        },
    });

    // Before switching to overview, charts stay unrevealed (animation hasn't prematurely run while hidden)
    const preWrap = f.document.querySelector('[data-oyiso-sales-charts]');
    assert.ok(preWrap, 'sales charts shell mounts');
    assert.equal(preWrap.querySelector('[data-sales-chart="revenue"] .oyiso-chart').getAttribute('data-chart-revealed'), 'false');
    assert.equal(preWrap.querySelector('[data-sales-chart="revenue"] svg.recharts-surface'), null);

    f.window.location.hash = '#tab=overview';
    f.window.dispatchEvent(new f.window.Event('hashchange'));
    for (let attempt = 0; attempt < 25; attempt++) {
        await settle(40);
        f.triggerResizeAll();
        if (f.document.querySelector('[data-oyiso-sales-charts] [data-sales-chart="revenue"] svg.recharts-surface')) {
            break;
        }
    }

    const chartsWrap = f.document.querySelector('[data-oyiso-sales-charts]');
    assert.ok(chartsWrap, 'sales charts container renders inside sales overview');
    assert.equal(chartsWrap.getAttribute('data-chart-range'), 'days7', 'defaults to 7-day chart range');
    assert.ok(chartsWrap.querySelector('.oyiso-sales-charts-range').textContent.includes('12/04 – 12/10'));

    const revSvg = chartsWrap.querySelector('[data-sales-chart="revenue"] svg.recharts-surface');
    assert.ok(revSvg, 'renders Recharts SVG area chart');
    assert.equal(chartsWrap.querySelector('[data-sales-chart="daily-products"]'), null, 'bottom stacked daily-products panel is removed to align with content tabs');
    assert.ok(chartsWrap.querySelector('[data-sales-ranking-list]'), 'renders unified scrollable sales ranking list');
    assert.ok(chartsWrap.querySelector('[data-sales-chart="products"]').textContent.includes('共 2 款 · 9 件'));
    assert.ok(chartsWrap.querySelector('[data-sales-chart="products"]').textContent.includes('Mint Pod Kit'));

    // Switching sidebar menus away and back preserves the exact mounted SVG without unmounting/redrawing
    f.window.location.hash = '#tab=shop/storefront-display';
    f.window.dispatchEvent(new f.window.Event('hashchange'));
    await settle();
    f.triggerResizeAll();
    await settle();
    f.window.location.hash = '#tab=overview';
    f.window.dispatchEvent(new f.window.Event('hashchange'));
    await settle();
    f.triggerResizeAll();
    await settle(60);

    assert.equal(chartsWrap.querySelector('[data-sales-chart="revenue"] svg.recharts-surface'), revSvg, 'revenue chart SVG stays mounted across menu switches');

    // Unified single time control lives in card header (no duplicate chart toolbar)
    const storeCard = f.document.querySelector('[data-oyiso-store-overview]');
    assert.equal(chartsWrap.querySelector('.oyiso-sales-charts-toolbar'), null, 'no duplicate chart-level period toolbar');
    const pickRange = label => [...storeCard.querySelectorAll('.oyiso-store-card-head .oyiso-overview-range-control [role="tab"]')].find(btn => btn.textContent.trim() === label);

    // Top KPI cards stay unified with default 7-day range
    assert.ok(storeCard.querySelector('[data-metric="revenue"]').textContent.includes('1,400.00 zł'));
    assert.ok(storeCard.querySelector('[data-metric="orders"]').textContent.includes('14'));

    // Switch unified range to 今日 and verify KPIs + hourly chart update together and persist in localStorage
    pickRange('今日').click();
    await settle();
    assert.equal(chartsWrap.getAttribute('data-chart-range'), 'today');
    assert.equal(f.window.localStorage.getItem('oyiso_overview_range'), 'today');
    assert.ok(storeCard.querySelector('[data-metric="revenue"]').textContent.includes('350.00 zł'));
    assert.ok(storeCard.querySelector('[data-metric="orders"]').textContent.includes('2'));
    assert.ok(chartsWrap.querySelector('[data-sales-chart="revenue"]').textContent.includes('今日分时销售额'));

    // Switch unified range to 30天
    const range30Btn = pickRange('30天');
    assert.ok(range30Btn, '30-day range toggle button exists in unified card header');
    range30Btn.click();
    await settle();

    assert.equal(chartsWrap.getAttribute('data-chart-range'), 'days30');
    assert.equal(f.window.localStorage.getItem('oyiso_overview_range'), 'days30');
    assert.ok(storeCard.querySelector('[data-metric="revenue"]').textContent.includes('1,860.00 zł'));
    assert.ok(storeCard.querySelector('[data-metric="orders"]').textContent.includes('37'));
    assert.ok(chartsWrap.querySelector('.oyiso-sales-charts-range').textContent.includes('11/11 – 12/10'));
    assert.ok(chartsWrap.querySelector('[data-sales-chart="products"]').textContent.includes('共 3 款 · 42 件'));
    assert.ok(chartsWrap.querySelector('[data-sales-chart="products"]').textContent.includes('Ice Grape'));

    // Unified range bar exposes strictly monotonic pure time spans (no mixed 按周/按月/按年 verbs)
    const rangeLabels = [...storeCard.querySelectorAll('.oyiso-store-card-head .oyiso-overview-range-control [role="tab"]')].map(btn => btn.textContent.trim());
    assert.deepEqual(rangeLabels, ['今日', '7天', '30天', '12周', '1年', '全部']);

    // Switch through 12周 / 1年 / 全部
    pickRange('12周').click();
    await settle();
    assert.equal(chartsWrap.getAttribute('data-chart-range'), 'weeks12');
    assert.ok(storeCard.querySelector('[data-metric="revenue"]').textContent.includes('3,500.00 zł'));
    assert.ok(chartsWrap.querySelector('[data-sales-chart="revenue"]').textContent.includes('每周销售额'));
    assert.ok(chartsWrap.querySelector('[data-sales-chart="products"]').textContent.includes('88 件'));

    pickRange('1年').click();
    await settle();
    assert.equal(chartsWrap.getAttribute('data-chart-range'), 'months12');
    assert.ok(storeCard.querySelector('[data-metric="revenue"]').textContent.includes('12,000.00 zł'));
    assert.ok(chartsWrap.querySelector('[data-sales-chart="revenue"]').textContent.includes('每月销售额'));
    assert.ok(chartsWrap.querySelector('[data-sales-chart="products"]').textContent.includes('260 件'));

    pickRange('全部').click();
    await settle();
    assert.equal(chartsWrap.getAttribute('data-chart-range'), 'all');
    assert.equal(f.window.localStorage.getItem('oyiso_overview_range'), 'all');
    assert.ok(storeCard.querySelector('[data-metric="revenue"]').textContent.includes('100,000.00 zł'));
    assert.ok(chartsWrap.querySelector('[data-sales-chart="revenue"]').textContent.includes('累计销售额'));
    assert.ok(chartsWrap.querySelector('[data-sales-chart="products"]').textContent.includes('产品总销量排名'));

    // Auto-refresh defaults to 5s and lets the user switch and persist interval
    const autoBtn = f.document.querySelector('[data-auto-refresh-trigger]');
    assert.ok(autoBtn, 'auto-refresh control renders in overview card header');
    assert.equal(autoBtn.getAttribute('data-active'), 'true');
    assert.ok(autoBtn.textContent.includes('5s'));
    autoBtn.click();
    await settle();
    const opt10 = f.document.querySelector('[data-auto-refresh-option="10"]');
    assert.ok(opt10, '10s auto-refresh menu option renders');
    opt10.click();
    await settle();
    assert.ok(autoBtn.textContent.includes('10s'));
    assert.equal(f.window.localStorage.getItem('oyiso_overview_auto_refresh_sec'), '10');

    autoBtn.click();
    await settle();
    const optOff = f.document.querySelector('[data-auto-refresh-option="0"]');
    optOff.click();
    await settle();
    assert.equal(autoBtn.getAttribute('data-active'), 'false');
    assert.equal(f.window.localStorage.getItem('oyiso_overview_auto_refresh_sec'), '0');
});

test('overview hides Sales and Products tabs without WooCommerce and supports detailed views smooth chart + load-more ranking', async t => {
    const postDays7 = [
        { key: '2026-12-10', date: '2026-12-10', label: '12/10', views: 12, viewsFormatted: '12' },
        { key: '2026-12-11', date: '2026-12-11', label: '12/11', views: 34, viewsFormatted: '34' },
        { key: '2026-12-12', date: '2026-12-12', label: '12/12', views: 88, viewsFormatted: '88' },
        { key: '2026-12-13', date: '2026-12-13', label: '12/13', views: 45, viewsFormatted: '45' },
        { key: '2026-12-14', date: '2026-12-14', label: '12/14', views: 60, viewsFormatted: '60' },
        { key: '2026-12-15', date: '2026-12-15', label: '12/15', views: 52, viewsFormatted: '52' },
        { key: '2026-12-16', date: '2026-12-16', label: '12/16', views: 79, viewsFormatted: '79' },
    ];
    const postDays30 = [
        ...postDays7,
        { key: '2026-12-09', date: '2026-12-09', label: '12/09', views: 40, viewsFormatted: '40' },
    ];

    const f = createFixture(t, {
        extraSections: '<section class="oyiso-settings-section" data-section-id="overview" hidden></section>',
        extraSchema: {
            overview: {
                woocommerceActive: false,
                badges: {},
                alerts: [],
                store: { currency: 'PLN', periods: { today: { revenueFormatted: '99 zł', orders: 1 } } },
                products: { published: 10, outOfStock: 5, lowStock: 0, stockAlerts: 0 },
                posts: {
                    updatedAt: '19:30:00',
                    published: 18,
                    draft: 1,
                    pending: 0,
                    scheduled: 0,
                    latestPublished: {
                        id: 101,
                        title: '电子烟雾化芯保养指南：超长标题截断测试',
                        date: '12-16 14:20',
                        dateFull: '2026-12-16 14:20',
                        url: '#post-101',
                    },
                    pendingComments: 0,
                    commentsDisabled: false,
                    viewsEnabled: true,
                    viewsTotal: 1520,
                    viewsTotalFormatted: '1,520',
                    views7d: 370,
                    views7dFormatted: '370',
                    viewsAnalytics: {
                        today: {
                            rangeSpan: '今日 · 2026-12-16',
                            cumulative: false,
                            points: [
                                { key: '2026-12-16 09', date: '2026-12-16 09:00 – 09:59', label: '09:00', views: 28, viewsFormatted: '28' },
                                { key: '2026-12-16 14', date: '2026-12-16 14:00 – 14:59', label: '14:00', views: 51, viewsFormatted: '51' },
                            ],
                            totalViews: 79,
                            totalViewsFormatted: '79',
                            deltaPct: 51.9,
                            deltaDirection: 'up',
                            compareLabel: '较昨日',
                            activeItems: 2,
                            ranking: [
                                { id: 101, rank: 1, title: '电子烟雾化芯保养指南', views: 54, viewsFormatted: '54', sharePct: 68.4, url: '#post-101' },
                                { id: 102, rank: 2, title: '新品口味对比评测', views: 25, viewsFormatted: '25', sharePct: 31.6, url: '#post-102' },
                            ],
                            rankingTotal: 2,
                            nextOffset: 2,
                            hasMore: false,
                        },
                        days7: {
                            rangeSpan: '12/10 – 12/16',
                            cumulative: false,
                            points: postDays7,
                            totalViews: 370,
                            totalViewsFormatted: '370',
                            deltaPct: 24.5,
                            deltaDirection: 'up',
                            compareLabel: '较前 7 天',
                            activeItems: 4,
                            ranking: [
                                { id: 101, rank: 1, title: '电子烟雾化芯保养指南', views: 180, viewsFormatted: '180', sharePct: 48.6, url: '#post-101' },
                                { id: 102, rank: 2, title: '新品口味对比评测', views: 110, viewsFormatted: '110', sharePct: 29.7, url: '#post-102' },
                            ],
                            rankingTotal: 4,
                            nextOffset: 2,
                            hasMore: true,
                        },
                        days30: {
                            rangeSpan: '11/17 – 12/16',
                            cumulative: false,
                            points: postDays30,
                            totalViews: 840,
                            totalViewsFormatted: '840',
                            deltaPct: 10,
                            deltaDirection: 'up',
                            compareLabel: '较前 30 天',
                            activeItems: 2,
                            ranking: [
                                { id: 101, rank: 1, title: '电子烟雾化芯保养指南', views: 500, viewsFormatted: '500', sharePct: 59.5, url: '#post-101' },
                            ],
                            rankingTotal: 1,
                            nextOffset: 1,
                            hasMore: false,
                        },
                        all: {
                            rangeSpan: '全部历史累计 · 2026-07 至今',
                            cumulative: true,
                            points: [
                                { key: '2026-11', date: '2026年11月', label: '11月', views: 1150, viewsFormatted: '1,150', periodViews: 400, periodViewsFormatted: '400' },
                                { key: '2026-12', date: '2026年12月', label: '12月', views: 1520, viewsFormatted: '1,520', periodViews: 370, periodViewsFormatted: '370' },
                            ],
                            totalViews: 1520,
                            totalViewsFormatted: '1,520',
                            activeItems: 4,
                            ranking: [
                                { id: 101, rank: 1, title: '电子烟雾化芯保养指南', views: 720, viewsFormatted: '720', sharePct: 47.4, url: '#post-101' },
                            ],
                            rankingTotal: 1,
                            nextOffset: 1,
                            hasMore: false,
                        },
                    },
                    links: { all: '#all-posts', published: '#pub-posts', views: '#post-views' },
                },
                pages: {
                    updatedAt: '19:30:00',
                    published: 5,
                    draft: 1,
                    pending: 0,
                    scheduled: 0,
                    viewsEnabled: true,
                    viewsTotal: 420,
                    viewsTotalFormatted: '420',
                    views7d: 65,
                    views7dFormatted: '65',
                    viewsAnalytics: {
                        today: {
                            rangeSpan: '今日 · 2026-12-16',
                            cumulative: false,
                            points: [
                                { key: '2026-12-16 09', date: '2026-12-16 09:00 – 09:59', label: '09:00', views: 28, viewsFormatted: '28' },
                                { key: '2026-12-16 14', date: '2026-12-16 14:00 – 14:59', label: '14:00', views: 51, viewsFormatted: '51' },
                            ],
                            totalViews: 79,
                            totalViewsFormatted: '79',
                            deltaPct: 51.9,
                            deltaDirection: 'up',
                            compareLabel: '较昨日',
                            activeItems: 2,
                            ranking: [
                                { id: 101, rank: 1, title: '电子烟雾化芯保养指南', views: 54, viewsFormatted: '54', sharePct: 68.4, url: '#post-101' },
                                { id: 102, rank: 2, title: '新品口味对比评测', views: 25, viewsFormatted: '25', sharePct: 31.6, url: '#post-102' },
                            ],
                            rankingTotal: 2,
                            nextOffset: 2,
                            hasMore: false,
                        },
                        days7: {
                            rangeSpan: '12/10 – 12/16',
                            cumulative: false,
                            points: postDays7,
                            totalViews: 65,
                            totalViewsFormatted: '65',
                            activeItems: 1,
                            ranking: [
                                { id: 201, rank: 1, title: '关于我们', views: 65, viewsFormatted: '65', sharePct: 100, url: '#page-201' },
                            ],
                            rankingTotal: 1,
                            nextOffset: 1,
                            hasMore: false,
                        },
                    },
                    links: { all: '#all-pages', published: '#pub-pages', draft: '#draft-pages', views: '#page-views' },
                },
            },
        },
    });

    Object.defineProperty(f.window.HTMLElement.prototype, 'clientWidth', {
        configurable: true,
        get() {
            if (!this.classList?.contains('oyiso-chart')) return 0;
            return this.closest('[hidden]') ? 0 : 520;
        },
    });
    Object.defineProperty(f.window.HTMLElement.prototype, 'clientHeight', {
        configurable: true,
        get() {
            if (!this.classList?.contains('oyiso-chart')) return 0;
            return this.closest('[hidden]') ? 0 : 232;
        },
    });

    f.window.location.hash = '#tab=overview';
    f.window.dispatchEvent(new f.window.Event('hashchange'));
    for (let attempt = 0; attempt < 25; attempt++) {
        await settle(40);
        f.triggerResizeAll();
        if (f.document.querySelector('[data-oyiso-views-analytics="post"] svg.recharts-surface')) break;
    }

    const storeCard = f.document.querySelector('[data-oyiso-store-overview]');
    assert.ok(storeCard);

    // Without WooCommerce, Sales & Products tabs are hidden; only 文章 and 页面 remain
    const domainTabs = [...storeCard.querySelectorAll('.oyiso-store-card-title [role="tab"]')].map(btn => btn.textContent.trim());
    assert.deepEqual(domainTabs, ['文章', '页面'], 'only Posts and Pages tabs appear when WooCommerce is inactive');

    // Posts views smooth AreaChart + initial ranking slice render
    const viewsWrap = storeCard.querySelector('[data-oyiso-views-analytics="post"]');
    assert.ok(viewsWrap, 'post views analytics panel renders');
    assert.ok(viewsWrap.querySelector('svg.recharts-surface'), 'post views smooth Recharts AreaChart renders');
    assert.ok(storeCard.querySelector('[data-metric="posts-views"]').textContent.includes('370'), 'KPI card reflects selected 7-day views');
    assert.ok(storeCard.querySelector('[data-metric="posts-views"]').textContent.includes('+24.5%'));
    assert.equal(viewsWrap.querySelectorAll('[data-views-ranking-list="post"] .oyiso-views-ranking-row').length, 2);

    // Click "加载更多" to fetch page 2 via overview_view_ranking AJAX operation
    let capturedParams = null;
    f.window.fetch = async (_url, init) => {
        capturedParams = new URLSearchParams(String(init?.body || ''));
        return {
            ok: true,
            status: 200,
            async json() {
                return {
                    success: true,
                    data: {
                        postType: 'post',
                        range: 'days7',
                        items: [
                            { id: 103, rank: 3, title: '电池安全使用须知', views: 50, viewsFormatted: '50', sharePct: 13.5, url: '#post-103' },
                            { id: 104, rank: 4, title: '新手入门 FAQ', views: 30, viewsFormatted: '30', sharePct: 8.1, url: '#post-104' },
                        ],
                        totalCount: 4,
                        nextOffset: 4,
                        hasMore: false,
                    },
                };
            },
        };
    };

    const loadMoreBtn = viewsWrap.querySelector('[data-views-load-more="post"]');
    assert.ok(loadMoreBtn && loadMoreBtn.textContent.includes('剩余 2 篇'));
    loadMoreBtn.click();
    await settle();

    assert.equal(capturedParams.get('operation'), 'overview_view_ranking');
    assert.equal(capturedParams.get('post_type'), 'post');
    assert.equal(capturedParams.get('range'), 'days7');
    assert.equal(capturedParams.get('offset'), '2');
    assert.equal(viewsWrap.querySelectorAll('[data-views-ranking-list="post"] .oyiso-views-ranking-row').length, 4);
    assert.ok(viewsWrap.textContent.includes('电池安全使用须知') && viewsWrap.textContent.includes('新手入门 FAQ'));
    assert.equal(viewsWrap.querySelector('[data-views-load-more="post"]'), null, 'load-more button disappears when all items are loaded');
    assert.ok(viewsWrap.textContent.includes('已加载全部 4 篇'));

    // Switching unified views range in header updates both KPI tile and views panel (including 今日 hourly granularity)
    const pickViewsRange = label => [...storeCard.querySelectorAll('.oyiso-store-card-head .oyiso-overview-range-control [role="tab"]')].find(btn => btn.textContent.trim() === label);
    pickViewsRange('今日').click();
    await settle();
    assert.equal(viewsWrap.getAttribute('data-views-range'), 'today');
    assert.ok(viewsWrap.textContent.includes('今日分时浏览量'));
    assert.ok(storeCard.querySelector('[data-metric="posts-views"]').textContent.includes('79'));
    assert.ok(storeCard.querySelector('[data-metric="posts-views"]').textContent.includes('较昨日'));

    pickViewsRange('30天').click();
    await settle();
    assert.equal(viewsWrap.getAttribute('data-views-range'), 'days30');
    assert.ok(storeCard.querySelector('[data-metric="posts-views"]').textContent.includes('840'));
    assert.equal(viewsWrap.querySelectorAll('[data-views-ranking-list="post"] .oyiso-views-ranking-row').length, 1);

    pickViewsRange('全部').click();
    await settle();
    assert.equal(viewsWrap.getAttribute('data-views-range'), 'all');
    assert.ok(viewsWrap.textContent.includes('累计浏览量'));
    assert.ok(storeCard.querySelector('[data-metric="posts-views"]').textContent.includes('1,520'));

    // Truncation-aware SettingsTooltip stays silent when text fits, and opens only when text overflows
    const latestLink = storeCard.querySelector('[data-latest="posts-published"]');
    const latestTitle = latestLink?.querySelector('.oyiso-store-metric-latest-title');
    assert.ok(latestLink && latestTitle, 'latest post link & ellipsis title render');
    Object.defineProperty(latestTitle, 'clientWidth', { configurable: true, get: () => 180 });
    Object.defineProperty(latestTitle, 'scrollWidth', { configurable: true, get: () => 180 });
    latestLink.focus();
    await settle();
    assert.equal(f.document.querySelector('.oyiso-settings-tooltip'), null, 'non-truncated title does not pop a redundant tooltip');

    latestLink.blur();
    await settle();

    Object.defineProperty(latestTitle, 'scrollWidth', { configurable: true, get: () => 280 });
    latestLink.focus();
    await settle();
    const truncTip = f.document.querySelector('.oyiso-settings-tooltip');
    assert.ok(truncTip && truncTip.textContent.includes('电子烟雾化芯保养指南：超长标题截断测试'), 'truncated title opens tooltip with full text');

    // Labeled AutoRefreshControl button does not attach a redundant tooltip
    const autoTrigger = storeCard.querySelector('[data-auto-refresh-trigger]');
    assert.ok(autoTrigger);
    latestLink.blur();
    await settle();
    autoTrigger.focus();
    await settle();
    assert.equal(f.document.querySelector('.oyiso-settings-tooltip'), null, 'self-explanatory AutoRefreshControl button does not pop a tooltip');
});

test('overview chart entrance animation does not restart when rapidly switching tabs mid-animation', async t => {
    const mkPoints = scale => Array.from({ length: 7 }, (_, idx) => ({
        date: `2026-12-1${idx + 2}`,
        label: `12/1${idx + 2}`,
        views: (idx + 1) * scale,
        viewsFormatted: String((idx + 1) * scale),
    }));
    const mkEntity = scale => ({
        published: 8,
        draft: 2,
        viewsEnabled: true,
        viewsAnalytics: {
            days7: {
                rangeSpan: '12/12 – 12/18',
                cumulative: false,
                totalViews: 28 * scale,
                totalViewsFormatted: String(28 * scale),
                points: mkPoints(scale),
                ranking: [],
                rankingTotal: 0,
                hasMore: false,
            },
        },
        links: { all: '#all' },
    });

    const f = createFixture(t, {
        extraSections: '<section class="oyiso-settings-section" data-section-id="overview" hidden></section>',
        extraSchema: {
            overview: {
                woocommerceActive: false,
                posts: mkEntity(10),
                pages: mkEntity(5),
                labels: {},
                badges: {},
                alerts: [],
                environment: { items: [] },
            },
        },
    });

    f.window.matchMedia = () => ({ matches: false, addEventListener() {}, removeEventListener() {} });
    Object.defineProperty(f.window.HTMLElement.prototype, 'clientWidth', {
        configurable: true,
        get() {
            if (!this.classList?.contains('oyiso-chart')) return 0;
            return this.closest('[hidden]') ? 0 : 520;
        },
    });
    Object.defineProperty(f.window.HTMLElement.prototype, 'clientHeight', {
        configurable: true,
        get() {
            if (!this.classList?.contains('oyiso-chart')) return 0;
            return this.closest('[hidden]') ? 0 : 232;
        },
    });

    f.window.location.hash = '#tab=overview';
    f.window.dispatchEvent(new f.window.Event('hashchange'));
    for (let i = 0; i < 20; i++) {
        await settle(25);
        f.triggerResizeAll();
        if (f.document.querySelector('[data-oyiso-views-analytics="post"] svg.recharts-surface .recharts-area-curve')) {
            break;
        }
    }

    const storeCard = f.document.querySelector('[data-oyiso-store-overview]');
    assert.ok(storeCard);
    const pickTab = label => [...storeCard.querySelectorAll('.oyiso-store-card-title [role="tab"]')].find(btn => btn.textContent.trim() === label);

    const postWrap = storeCard.querySelector('[data-oyiso-views-analytics="post"]');
    const getRevealProgress = wrap => {
        const rect = wrap?.querySelector('.recharts-area clipPath rect');
        if (!rect) return Infinity;
        return Number(rect.getAttribute('width') || 0);
    };

    // Let the first intro animation advance clearly past animationBegin (80ms) while still mid-flight (< 720ms)
    await settle(240);
    const midPostW = getRevealProgress(postWrap);
    assert.ok(Number.isFinite(midPostW) && midPostW > 20, `post chart reveal clip should be mid-flight (got width=${midPostW})`);

    // Switch to 页面 for the first time and let its animation enter mid-flight too
    pickTab('页面').click();
    await settle(40);
    f.triggerResizeAll();
    const pageWrap = storeCard.querySelector('[data-oyiso-views-analytics="page"]');
    for (let i = 0; i < 10; i++) {
        if (pageWrap?.querySelector('svg.recharts-surface .recharts-area-curve')) break;
        await settle(20);
        f.triggerResizeAll();
    }
    await settle(200);
    const midPageW = getRevealProgress(pageWrap);
    assert.ok(Number.isFinite(midPageW) && midPageW > 20, `page chart reveal clip should be mid-flight (got width=${midPageW})`);

    // Rapidly toggle back and forth while animations are still in progress; reveal width must never reset toward 0
    pickTab('文章').click();
    await settle(40);
    const afterPostReturnW = getRevealProgress(postWrap);
    assert.ok(
        afterPostReturnW >= midPostW - 1,
        `rapidly switching tabs must not restart the in-flight post animation (before=${midPostW}, after=${afterPostReturnW})`
    );

    pickTab('页面').click();
    await settle(40);
    const afterPageReturnW = getRevealProgress(pageWrap);
    assert.ok(
        afterPageReturnW >= midPageW - 1,
        `rapidly switching tabs must not restart the in-flight page animation (before=${midPageW}, after=${afterPageReturnW})`
    );

    pickTab('文章').click();
    await settle(40);
    const afterSecondPostW = getRevealProgress(postWrap);
    assert.ok(
        afterSecondPostW >= afterPostReturnW - 1,
        `repeated rapid tab switches must keep advancing post animation without reset (prev=${afterPostReturnW}, next=${afterSecondPostW})`
    );

    // Wait for both animations to complete (clipPath removed) and verify switching tabs never replays them
    await settle(750);
    assert.equal(getRevealProgress(postWrap), Infinity, 'post chart entrance animation should complete and remove reveal clip');
    assert.equal(getRevealProgress(pageWrap), Infinity, 'page chart entrance animation should complete and remove reveal clip');

    pickTab('页面').click();
    await settle(50);
    assert.equal(getRevealProgress(pageWrap), Infinity, 'completed page chart must not replay reveal animation on tab switch');
    pickTab('文章').click();
    await settle(50);
    assert.equal(getRevealProgress(postWrap), Infinity, 'completed post chart must not replay reveal animation on tab switch');
});

test('overview range restores saved localStorage choice and falls back to 7 days on invalid stored value', async t => {
    const mkView = total => ({
        rangeSpan: '12/12 – 12/18',
        cumulative: false,
        totalViews: total,
        totalViewsFormatted: String(total),
        points: [{ date: '2026-12-18', label: '12/18', views: total, viewsFormatted: String(total) }],
        ranking: [],
        rankingTotal: 0,
        hasMore: false,
    });
    const overview = {
        woocommerceActive: false,
        posts: {
            published: 5,
            draft: 0,
            viewsEnabled: true,
            viewsAnalytics: {
                today: mkView(12),
                days7: mkView(70),
                days30: mkView(300),
                all: mkView(900),
            },
            links: { all: '#all' },
        },
        labels: {},
        badges: {},
        alerts: [],
        environment: { items: [] },
    };

    const restored = createFixture(t, {
        extraSections: '<section class="oyiso-settings-section" data-section-id="overview" hidden></section>',
        extraSchema: { overview },
        initialStorage: { oyiso_overview_range: 'days30' },
    });
    await settle();
    assert.equal(
        restored.document.querySelector('[data-oyiso-views-analytics="post"]').getAttribute('data-views-range'),
        'days30',
        'stored localStorage range should be restored on load'
    );

    const invalid = createFixture(t, {
        extraSections: '<section class="oyiso-settings-section" data-section-id="overview" hidden></section>',
        extraSchema: { overview },
        initialStorage: { oyiso_overview_range: 'invalid_range' },
    });
    await settle();
    assert.equal(
        invalid.document.querySelector('[data-oyiso-views-analytics="post"]').getAttribute('data-views-range'),
        'days7',
        'invalid localStorage range should fall back to default 7 days'
    );
});

test('VariablePreview renders live template preview, reacts to chip insert, cleans dashes, and uses fallback when empty', async t => {
    const f = createFixture(t, {
        extraFields: [{
            key: 'oyiso-setting-naming',
            id: 'naming_rule',
            name: 'oyiso[oyiso_wc_variation_split_options][naming_rule]',
            type: 'text',
            title: '命名规则',
            value: '{parent} {attr}',
            default: '{parent} {attr}',
            variables: {
                '{parent}': '父商品名称',
                '{attr}': '属性值',
                '{sku}': '变体 SKU',
                '{id}': '变体 ID',
            },
            preview: {
                samples: {
                    '{parent}': '示例商品',
                    '{attr}': '红色 / XL',
                    '{sku}': 'DEMO-RED-XL',
                    '{id}': '1024',
                },
                fallback: '示例商品',
                clean_dashes: true,
            },
        }],
        extraHtml: '<div class="oyiso-setting"><div class="oyiso-setting-body"><div data-setting-control="oyiso-setting-naming"></div></div></div>',
    });
    await settle();

    const input = f.document.getElementById('oyiso-setting-naming');
    const previewValue = () => f.document.querySelector('.oyiso-var-preview-value')?.textContent || '';
    assert.ok(input, 'naming rule input mounts');
    assert.equal(previewValue(), '示例商品 红色 / XL');

    // Click {sku} variable chip -> appends token and updates preview live
    const skuChip = [...f.document.querySelectorAll('.oyiso-var-chip')].find(el => el.textContent.includes('{sku}'));
    assert.ok(skuChip);
    input.setSelectionRange(input.value.length, input.value.length);
    skuChip.click();
    await settle();
    assert.equal(input.value, '{parent} {attr}{sku}');
    assert.equal(previewValue(), '示例商品 红色 / XLDEMO-RED-XL');

    // Redundant dashes & leading/trailing dashes cleaned identically to PHP
    const setVal = val => {
        Object.getOwnPropertyDescriptor(f.window.HTMLInputElement.prototype, 'value').set.call(input, val);
        input.dispatchEvent(new f.window.Event('input', { bubbles: true }));
    };
    setVal(' - {parent} - - {attr} - ');
    await settle();
    assert.equal(previewValue(), '示例商品 - 红色 / XL');

    // Empty template falls back to parent product sample
    setVal('   ');
    await settle();
    assert.equal(previewValue(), '示例商品');
});

test('tabbed controls render Lucide icons from PHP icon classes and support flat aligned cascading switches', async t => {
    const f = createFixture(t, {
        extraTabs: [{
            key: 'oyiso-setting-cvm-tabs',
            titles: ['文章', '商品', '页面'],
            icons: ['fas fa-thumbtack', 'fas fa-box', 'fas fa-file'],
        }],
        extraFields: [
            {
                key: 'oyiso-setting-cvm-post-enabled',
                id: 'oyiso_content_view_metrics_post_enabled',
                name: 'oyiso[oyiso_content_view_metrics_options][oyiso_content_view_metrics_post_enabled]',
                type: 'switcher',
                title: '记录浏览量',
                label: '开启后统计文章前台浏览量。',
                value: true,
                default: true,
            },
            {
                key: 'oyiso-setting-cvm-post-column',
                id: 'oyiso_content_view_metrics_post_show_column',
                name: 'oyiso[oyiso_content_view_metrics_options][oyiso_content_view_metrics_post_show_column]',
                type: 'switcher',
                title: '列表展示',
                label: '在后台文章列表新增浏览量列，关闭不影响数据采集。',
                value: true,
                default: false,
            },
            {
                key: 'oyiso-setting-cvm-post-polling',
                id: 'oyiso_content_view_metrics_post_polling',
                name: 'oyiso[oyiso_content_view_metrics_options][oyiso_content_view_metrics_post_polling]',
                type: 'switcher',
                title: '实时轮询刷新',
                label: '每次请求完成 5 秒后通过 AJAX 自动刷新后台列表中的浏览量。',
                value: false,
                default: false,
            },
        ],
        extraHtml: `
            <div class="oyiso-setting oyiso-setting-tabbed" data-setting-id="oyiso_content_view_metrics_options">
                <div class="oyiso-setting-title"><span class="oyiso-setting-label">内容类型</span></div>
                <div class="oyiso-setting-body">
                    <div id="oyiso-setting-cvm-tabs" class="oyiso-settings-tabbar"></div>
                    <div class="oyiso-settings-tab-panels" data-settings-tab-panels="oyiso-setting-cvm-tabs">
                        <div class="oyiso-settings-tab-content" data-settings-tab="oyiso-setting-cvm-tabs" data-tab-index="0">
                            <div class="oyiso-setting oyiso-setting-switcher" data-setting-id="oyiso_content_view_metrics_post_enabled">
                                <div class="oyiso-setting-title"><span class="oyiso-setting-label">记录浏览量</span></div>
                                <div class="oyiso-setting-body">
                                    <div data-setting-control="oyiso-setting-cvm-post-enabled"></div>
                                </div>
                            </div>
                            <div class="oyiso-setting oyiso-setting-switcher" data-setting-id="oyiso_content_view_metrics_post_show_column" data-setting-when='[["oyiso[oyiso_content_view_metrics_options][oyiso_content_view_metrics_post_enabled]","==",true]]'>
                                <div class="oyiso-setting-title"><span class="oyiso-setting-label">列表展示</span></div>
                                <div class="oyiso-setting-body">
                                    <div data-setting-control="oyiso-setting-cvm-post-column"></div>
                                </div>
                            </div>
                            <div class="oyiso-setting oyiso-setting-switcher" data-setting-id="oyiso_content_view_metrics_post_polling" data-setting-when='[["oyiso[oyiso_content_view_metrics_options][oyiso_content_view_metrics_post_enabled]","==",true],["oyiso[oyiso_content_view_metrics_options][oyiso_content_view_metrics_post_show_column]","==",true]]'>
                                <div class="oyiso-setting-title"><span class="oyiso-setting-label">实时轮询刷新</span></div>
                                <div class="oyiso-setting-body">
                                    <div data-setting-control="oyiso-setting-cvm-post-polling"></div>
                                </div>
                            </div>
                        </div>
                        <div class="oyiso-settings-tab-content" data-settings-tab="oyiso-setting-cvm-tabs" data-tab-index="1" hidden></div>
                        <div class="oyiso-settings-tab-content" data-settings-tab="oyiso-setting-cvm-tabs" data-tab-index="2" hidden></div>
                    </div>
                </div>
            </div>
        `,
    });
    await settle();

    const tabButtons = [...f.document.querySelectorAll('#oyiso-setting-cvm-tabs .oyiso-segmented-item')];
    assert.equal(tabButtons.length, 3, 'renders all three content type tabs');
    assert.deepEqual(tabButtons.map(btn => btn.textContent.trim()), ['文章', '商品', '页面']);
    for (const btn of tabButtons) {
        assert.ok(btn.querySelector('svg'), `tab "${btn.textContent.trim()}" renders a Lucide SVG icon`);
    }

    const panel = f.document.querySelector('[data-settings-tab="oyiso-setting-cvm-tabs"][data-tab-index="0"]');
    const enabledRow = panel.querySelector(':scope > [data-setting-id="oyiso_content_view_metrics_post_enabled"]');
    const columnRow = panel.querySelector(':scope > [data-setting-id="oyiso_content_view_metrics_post_show_column"]');
    const pollingRow = panel.querySelector(':scope > [data-setting-id="oyiso_content_view_metrics_post_polling"]');

    assert.ok(enabledRow && columnRow && pollingRow, 'all three switches sit as direct sibling rows');
    assert.equal(panel.querySelector('.oyiso-setting-children'), null, 'flat sibling switches do not wrap in nested children');
    assert.equal(columnRow.classList.contains('oyiso-setting-dependent-hidden'), false);
    assert.equal(pollingRow.classList.contains('oyiso-setting-dependent-hidden'), false);

    // Turning off show_column hides polling while keeping show_column visible
    columnRow.querySelector('[data-setting-control="oyiso-setting-cvm-post-column"] [role="switch"]').click();
    await settle();
    assert.equal(pollingRow.classList.contains('oyiso-setting-dependent-hidden'), true);
    assert.equal(columnRow.classList.contains('oyiso-setting-dependent-hidden'), false);

    // Turning off enabled hides both dependent rows; turning back on restores show_column (polling stays hidden since column is off)
    enabledRow.querySelector('[data-setting-control="oyiso-setting-cvm-post-enabled"] [role="switch"]').click();
    await settle();
    assert.equal(columnRow.classList.contains('oyiso-setting-dependent-hidden'), true);
    assert.equal(pollingRow.classList.contains('oyiso-setting-dependent-hidden'), true);

    enabledRow.querySelector('[data-setting-control="oyiso-setting-cvm-post-enabled"] [role="switch"]').click();
    await settle();
    assert.equal(columnRow.classList.contains('oyiso-setting-dependent-hidden'), false);
    assert.equal(pollingRow.classList.contains('oyiso-setting-dependent-hidden'), true);
});

test('dependent children container animates as a single clipped drawer with zero post-finish snap and survives mid-collapse mutations', async t => {
    const f = createFixture(t, {
        extraFields: [
            {
                key: 'oyiso-setting-drawer-toggle',
                id: 'drawer_enabled',
                name: 'oyiso[drawer_enabled]',
                type: 'switcher',
                title: '启用子项抽屉',
                value: true,
                default: true,
            },
        ],
        extraHtml: `
            <div class="oyiso-setting oyiso-setting-switcher" data-setting-id="drawer_enabled">
                <div class="oyiso-setting-title"><span class="oyiso-setting-label">启用子项抽屉</span></div>
                <div class="oyiso-setting-body">
                    <div data-setting-control="oyiso-setting-drawer-toggle"></div>
                    <div class="oyiso-setting-children">
                        <div class="oyiso-setting oyiso-setting-text" data-setting-id="drawer_child_1" data-setting-when='[["oyiso[drawer_enabled]","==",true]]'>
                            <div class="oyiso-setting-title"><span class="oyiso-setting-label">子项 1</span></div>
                            <div class="oyiso-setting-body">A</div>
                        </div>
                        <div class="oyiso-setting oyiso-setting-text" data-setting-id="drawer_child_2" data-setting-when='[["oyiso[drawer_enabled]","==",true]]'>
                            <div class="oyiso-setting-title"><span class="oyiso-setting-label">子项 2</span></div>
                            <div class="oyiso-setting-body">B</div>
                        </div>
                        <div class="oyiso-setting oyiso-setting-text" data-setting-id="drawer_child_3" data-setting-when='[["oyiso[drawer_enabled]","==",true]]'>
                            <div class="oyiso-setting-title"><span class="oyiso-setting-label">子项 3</span></div>
                            <div class="oyiso-setting-body">C</div>
                        </div>
                    </div>
                </div>
            </div>
        `,
    });
    await settle();

    const container = f.document.querySelector('[data-setting-id="drawer_enabled"] .oyiso-setting-children');
    const children = [...container.querySelectorAll(':scope > .oyiso-setting')];
    const containerCalls = [];
    const rowCalls = [];

    const mockAnimate = bucket => (keyframes, opts) => {
        const listeners = new Map();
        const anim = {
            keyframes,
            opts,
            cancelled: false,
            addEventListener(type, fn) { listeners.set(type, fn); },
            cancel() {
                this.cancelled = true;
                listeners.get('cancel')?.();
            },
            finish() { listeners.get('finish')?.(); },
        };
        bucket.push(anim);
        return anim;
    };

    // Simulate real browser :nth-last-child(1 of :not(.oyiso-setting-dependent-hidden)) height dependency:
    // non-last visible rows are 60px, last visible row is 48px.
    const visibleChildren = () => children.filter(el => !el.classList.contains('oyiso-setting-dependent-hidden'));
    container.getBoundingClientRect = () => {
        if (container.classList.contains('oyiso-setting-children-empty')) return { height: 0, width: 400, top: 0, bottom: 0, left: 0, right: 400 };
        const vis = visibleChildren();
        const h = vis.reduce((sum, _, idx) => sum + (idx === vis.length - 1 ? 48 : 60), 0);
        return { height: h, width: 400, top: 0, bottom: h, left: 0, right: 400 };
    };
    container.animate = mockAnimate(containerCalls);
    for (const row of children) {
        row.getBoundingClientRect = () => {
            const vis = visibleChildren();
            const idx = vis.indexOf(row);
            const h = idx === -1 ? 0 : (idx === vis.length - 1 ? 48 : 60);
            return { height: h, width: 400, top: 0, bottom: h, left: 0, right: 400 };
        };
        row.animate = mockAnimate(rowCalls);
    }

    const toggle = f.document.querySelector('[data-setting-id="drawer_enabled"] .oyiso-switch');

    // Collapse: animates container once with fill:'forwards' while keeping rows visible until finish
    toggle.click();
    await settle();

    assert.equal(containerCalls.length, 1, 'container animates as a single unified drawer on collapse');
    assert.equal(rowCalls.length, 0, 'individual child rows do not squish separately when whole container collapses');
    assert.equal(containerCalls[0].keyframes[0].height, '168px');
    assert.equal(containerCalls[0].keyframes[1].height, '0px');
    assert.equal(containerCalls[0].opts.fill, 'forwards');
    assert.equal(children.every(row => !row.classList.contains('oyiso-setting-dependent-hidden')), true, 'children stay visible until drawer finishes collapsing');

    // Unrelated DOM mutation mid-collapse must not snap children hidden prematurely
    const probe = f.document.createElement('span');
    f.document.querySelector('form').appendChild(probe);
    await settle();
    assert.equal(children.every(row => !row.classList.contains('oyiso-setting-dependent-hidden')), true, 'MutationObserver mid-collapse keeps children intact');
    probe.remove();

    containerCalls[0].finish();
    assert.equal(container.classList.contains('oyiso-setting-children-empty'), true);
    assert.equal(children.every(row => row.classList.contains('oyiso-setting-dependent-hidden')), true);
    assert.equal(containerCalls[0].cancelled, true, 'releases fill:forwards after display:none is applied');

    // Expand: reveals all children BEFORE measuring container height -> exact 168px (not 3*48=144px)
    toggle.click();
    await settle();

    assert.equal(containerCalls.length, 2, 'container animates as a single unified drawer on expand');
    assert.equal(rowCalls.length, 0, 'individual child rows do not animate separately when whole container expands');
    assert.equal(containerCalls[1].keyframes[0].height, '0px');
    assert.equal(containerCalls[1].keyframes[1].height, '168px', 'measures true final height after revealing all children');
    assert.equal(children.every(row => !row.classList.contains('oyiso-setting-dependent-hidden')), true);
    containerCalls[1].finish();
    assert.equal(container.style.overflow, '');
});

test('batch flat dependent rows reveal all before measuring and font metrics preserve Latin descenders', async t => {
    const f = createFixture(t, {
        extraHtml: `
            <div class="oyiso-setting oyiso-setting-dependent-hidden" data-setting-id="batch_1" data-setting-when='[["oyiso[oyiso_wc_checkout_maintenance_enabled]","==","1"]]'>
                <div class="oyiso-setting-title"><span class="oyiso-setting-label">行 1</span></div>
                <div class="oyiso-setting-body">1</div>
            </div>
            <div class="oyiso-setting oyiso-setting-dependent-hidden" data-setting-id="batch_2" data-setting-when='[["oyiso[oyiso_wc_checkout_maintenance_enabled]","==","1"]]'>
                <div class="oyiso-setting-title"><span class="oyiso-setting-label">行 2</span></div>
                <div class="oyiso-setting-body">2</div>
            </div>
        `,
    });
    await settle();

    const rows = [
        f.document.querySelector('[data-setting-id="batch_1"]'),
        f.document.querySelector('[data-setting-id="batch_2"]'),
    ];
    const anims = [];
    for (const row of rows) {
        row.getBoundingClientRect = () => {
            const vis = rows.filter(el => !el.classList.contains('oyiso-setting-dependent-hidden'));
            const idx = vis.indexOf(row);
            const h = idx === -1 ? 0 : (idx === vis.length - 1 ? 48 : 60);
            return { height: h, width: 400, top: 0, bottom: h, left: 0, right: 400 };
        };
        row.animate = (keyframes, opts) => {
            const listeners = new Map();
            const anim = {
                row,
                keyframes,
                opts,
                addEventListener(type, fn) { listeners.set(type, fn); },
                cancel() { listeners.get('cancel')?.(); },
                finish() { listeners.get('finish')?.(); },
            };
            anims.push(anim);
            return anim;
        };
    }

    const toggle = f.document.querySelector('[data-setting-id="oyiso_wc_checkout_maintenance_enabled"] .oyiso-switch');
    toggle.click();
    await settle();

    assert.equal(anims.length, 2);
    assert.equal(anims[0].keyframes[1].height, '60px', 'first sibling measures non-last height because second sibling is already unhidden');
    assert.equal(anims[1].keyframes[1].height, '48px', 'last sibling measures last-child height');

    for (const cssPath of [
        path.join(repo, 'src/admin/assets/settings.css'),
        path.join(repo, 'src/plugin-extensions/woocommerce-product-table/assets/css/product-table.css'),
    ]) {
        const css = fs.readFileSync(cssPath, 'utf8');
        const descents = [...css.matchAll(/descent-override:\s*(\d+)%/g)].map(m => Number(m[1]));
        assert.ok(descents.length >= 5, `${path.basename(cssPath)} defines Oyiso font-face overrides`);
        for (const pct of descents) {
            assert.ok(pct >= 26, `${path.basename(cssPath)} descent-override (${pct}%) must be >= 26% to avoid clipping Segoe UI / YaHei descenders`);
        }
    }
});

test('inline code.oyiso-copy-code in setting descriptions upgrades to click-to-copy button with feedback', async t => {
    const f = createFixture(t, {
        extraHtml: `
            <div class="oyiso-setting oyiso-setting-number" data-setting-id="age_minimum">
                <div class="oyiso-setting-title"><span class="oyiso-setting-label">法定最低年龄</span></div>
                <div class="oyiso-setting-body">
                    <p class="oyiso-setting-description">文案中的 <code class="oyiso-copy-code">{age}</code> 占位符将自动替换为该数值。</p>
                </div>
            </div>
        `,
    });
    await settle();

    const copiedTexts = [];
    Object.defineProperty(f.window.navigator, 'clipboard', {
        configurable: true,
        value: {
            writeText: async value => {
                copiedTexts.push(value);
            },
        },
    });

    const chip = f.document.querySelector('[data-setting-id="age_minimum"] button.oyiso-copy-code');
    assert.ok(chip, 'code.oyiso-copy-code upgrades into button.oyiso-copy-code');
    assert.equal(chip.querySelector('code')?.textContent, '{age}');
    assert.equal(chip.getAttribute('title'), null, 'uses Base UI tooltip instead of native title attribute');

    chip.click();
    await settle();

    assert.deepEqual(copiedTexts, ['{age}']);
    assert.equal(chip.getAttribute('data-copied'), 'true');
    assert.match(f.document.body.textContent, /已复制 \{age\}/);
});

test('TokenTextInput and RichEditor highlight configured placeholder tokens inline without mutating saved values', async t => {
    const f = createFixture(t, {
        extraFields: [
            {
                key: 'oyiso-setting-age-btn',
                id: 'age_confirm_button',
                name: 'oyiso[age_confirm_button]',
                type: 'text',
                title: '确认进入按钮',
                value: 'I am {age}+, Enter',
                default: 'I am {age}+, Enter',
                tokens: ['{age}'],
            },
            {
                key: 'oyiso-setting-age-msg',
                id: 'age_message',
                name: 'oyiso[age_message]',
                type: 'wp_editor',
                title: '验证说明',
                value: '<p>You must be at least {age} years old.</p>',
                default: '<p>You must be at least {age} years old.</p>',
                tokens: ['{age}'],
            },
        ],
        extraHtml: `
            <div class="oyiso-setting oyiso-setting-text" data-setting-id="age_confirm_button">
                <div class="oyiso-setting-title"><span id="oyiso-setting-age-btn-label" class="oyiso-setting-label">确认进入按钮</span></div>
                <div class="oyiso-setting-body"><div data-setting-control="oyiso-setting-age-btn"></div></div>
            </div>
            <div class="oyiso-setting oyiso-setting-wp_editor" data-setting-id="age_message">
                <div class="oyiso-setting-title"><span id="oyiso-setting-age-msg-label" class="oyiso-setting-label">验证说明</span></div>
                <div class="oyiso-setting-body"><div data-setting-control="oyiso-setting-age-msg"></div></div>
            </div>
        `,
    });
    await settle(60);

    const btnShell = f.document.querySelector('[data-setting-id="age_confirm_button"] .oyiso-token-input');
    assert.ok(btnShell, 'text field with tokens mounts single-line ProseMirror TokenTextInput');
    const btnMarks = [...btnShell.querySelectorAll('.oyiso-token-input-prosemirror .oyiso-token-mark')];
    assert.deepEqual(btnMarks.map(el => el.textContent), ['{age}']);

    const input = btnShell.querySelector('input[name="oyiso[age_confirm_button]"]');
    assert.equal(input.value, 'I am {age}+, Enter');
    input.value = 'Confirm {age} and {age}+';
    input.dispatchEvent(new f.window.Event('input', { bubbles: true }));
    await settle(40);
    assert.deepEqual(
        [...btnShell.querySelectorAll('.oyiso-token-input-prosemirror .oyiso-token-mark')].map(el => el.textContent),
        ['{age}', '{age}'],
        'single-line ProseMirror token marks update live as input changes'
    );

    // Pressing Enter inside TokenTextInput never splits into a second paragraph
    const pmEl = btnShell.querySelector('.oyiso-token-input-prosemirror');
    pmEl.dispatchEvent(new f.window.KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }));
    await settle();
    assert.equal(pmEl.querySelectorAll('p').length, 1, 'TokenTextInput stays strictly single-line on Enter');

    const editorHost = f.document.querySelector('[data-setting-id="age_message"]');
    const editorHidden = editorHost.querySelector('textarea[name="oyiso[age_message]"]');
    assert.equal(editorHidden.value, '<p>You must be at least {age} years old.</p>', 'saved HTML stays clean without wrapper tags');
    const pmMarks = [...editorHost.querySelectorAll('.oyiso-rich-editor-prosemirror .oyiso-token-mark')];
    assert.deepEqual(pmMarks.map(el => el.textContent), ['{age}'], 'ProseMirror decorates {age} inline');
});

test('overview manual refresh interrupts in-flight silent auto-refresh and keeps unified time range across tabs', async t => {
    const scheduled = [];
    const f = createFixture(t, {
        extraSections: '<section class="oyiso-settings-section" data-section-id="overview" hidden></section>',
        extraSchema: {
            overview: {
                woocommerceActive: true,
                badges: {},
                alerts: [],
                store: {
                    currency: 'PLN',
                    updatedAt: '13:00:00',
                    analytics: {
                        today: { rangeSpan: '今日 · 2026-12-17', cumulative: false, points: [], totalRevenue: 100, totalRevenueFormatted: '100,00 zł', totalOrders: 1, aovFormatted: '100,00 zł', totalQty: 1, topProducts: [] },
                        days7: { rangeSpan: '12/11 – 12/17', cumulative: false, points: [], totalRevenue: 700, totalRevenueFormatted: '700,00 zł', totalOrders: 7, aovFormatted: '100,00 zł', totalQty: 7, topProducts: [] },
                        days30: { rangeSpan: '11/18 – 12/17', cumulative: false, points: [], totalRevenue: 3000, totalRevenueFormatted: '3 000,00 zł', totalOrders: 30, aovFormatted: '100,00 zł', totalQty: 30, topProducts: [] },
                        weeks12: { rangeSpan: '近 12 周 · 09/28 – 12/17', cumulative: false, points: [], totalRevenue: 7719.85, totalRevenueFormatted: '7 719,85 zł', totalOrders: 45, aovFormatted: '171,55 zł', totalQty: 90, topProducts: [] },
                        months12: { rangeSpan: '近 12 个月 · 2026-01 – 2026-12', cumulative: false, points: [], totalRevenue: 20000, totalRevenueFormatted: '20 000,00 zł', totalOrders: 120, aovFormatted: '166,67 zł', totalQty: 240, topProducts: [] },
                        all: { rangeSpan: '全部历史累计 · 2026-07 至今', cumulative: true, points: [], totalRevenue: 20000, totalRevenueFormatted: '20 000,00 zł', totalOrders: 120, aovFormatted: '166,67 zł', totalQty: 240, topProducts: [] },
                    },
                    queue: { processing: 0, onHold: 0, pending: 0, actionable: 0 },
                    catalog: { published: 10, outOfStock: 0, lowStock: 0 },
                    links: {},
                },
                posts: {
                    updatedAt: '13:00:00',
                    published: 10,
                    draft: 0,
                    pending: 0,
                    scheduled: 0,
                    pendingComments: 0,
                    commentsDisabled: false,
                    viewsEnabled: true,
                    viewsTotal: 500,
                    viewsTotalFormatted: '500',
                    views7d: 120,
                    views7dFormatted: '120',
                    viewsAnalytics: {
                        today: { rangeSpan: '今日 · 2026-12-17', cumulative: false, points: [], totalViews: 15, totalViewsFormatted: '15', activeItems: 1, ranking: [], rankingTotal: 0, nextOffset: 0, hasMore: false },
                        days7: { rangeSpan: '12/11 – 12/17', cumulative: false, points: [], totalViews: 120, totalViewsFormatted: '120', activeItems: 2, ranking: [], rankingTotal: 0, nextOffset: 0, hasMore: false },
                        days30: { rangeSpan: '11/18 – 12/17', cumulative: false, points: [], totalViews: 260, totalViewsFormatted: '260', activeItems: 3, ranking: [], rankingTotal: 0, nextOffset: 0, hasMore: false },
                        weeks12: { rangeSpan: '近 12 周 · 09/28 – 12/17', cumulative: false, points: [], totalViews: 410, totalViewsFormatted: '410', activeItems: 4, ranking: [], rankingTotal: 0, nextOffset: 0, hasMore: false },
                        months12: { rangeSpan: '近 12 个月 · 2026-01 – 2026-12', cumulative: false, points: [], totalViews: 500, totalViewsFormatted: '500', activeItems: 5, ranking: [], rankingTotal: 0, nextOffset: 0, hasMore: false },
                        all: { rangeSpan: '全部历史累计 · 2026-07 至今', cumulative: true, points: [], totalViews: 500, totalViewsFormatted: '500', activeItems: 5, ranking: [], rankingTotal: 0, nextOffset: 0, hasMore: false },
                    },
                    links: {},
                },
            },
        },
    });

    const origSetTimeout = f.window.setTimeout.bind(f.window);
    f.window.setTimeout = (fn, delay, ...args) => {
        if (delay === 5000) {
            const id = origSetTimeout(() => {}, 60000);
            scheduled.push({ id, fn: () => fn(...args) });
            return id;
        }
        return origSetTimeout(fn, delay, ...args);
    };

    f.window.location.hash = '#tab=overview';
    f.window.dispatchEvent(new f.window.Event('hashchange'));
    await settle(40);

    const storeCard = f.document.querySelector('[data-oyiso-store-overview]');
    assert.ok(storeCard);

    // Selecting 12周 on 销售 tab stays synchronized when switching to 文章 tab
    const pickRange = label => [...storeCard.querySelectorAll('.oyiso-store-card-head .oyiso-overview-range-control [role="tab"]')].find(btn => btn.textContent.trim() === label);
    pickRange('12周').click();
    await settle();
    assert.equal(storeCard.querySelector('[data-oyiso-sales-charts]').getAttribute('data-chart-range'), 'weeks12');

    const postsTab = [...storeCard.querySelectorAll('.oyiso-store-card-title [role="tab"]')].find(btn => btn.textContent.trim() === '文章');
    assert.ok(postsTab);
    postsTab.click();
    await settle();
    const viewsWrap = storeCard.querySelector('[data-oyiso-views-analytics="post"]');
    assert.equal(viewsWrap.getAttribute('data-views-range'), 'weeks12', 'selected time range persists seamlessly across overview tabs');
    assert.ok(storeCard.querySelector('[data-metric="posts-views"]').textContent.includes('410'));

    const salesTab = [...storeCard.querySelectorAll('.oyiso-store-card-title [role="tab"]')].find(btn => btn.textContent.trim() === '销售');
    salesTab.click();
    await settle();

    // Start an in-flight silent auto-refresh (force=0) and click manual refresh before it settles
    assert.ok(scheduled.length > 0, '5s auto-refresh timer should be scheduled on overview');
    const calls = [];
    let resolveSilent = null;
    let resolveManual = null;
    f.window.fetch = (_url, init) => {
        const params = new URLSearchParams(String(init?.body || ''));
        const entry = {
            force: params.get('force'),
            aborted: false,
            signal: init?.signal || null,
        };
        if (init?.signal) {
            init.signal.addEventListener('abort', () => { entry.aborted = true; });
        }
        calls.push(entry);
        return new Promise(resolve => {
            if (entry.force === '0') {
                resolveSilent = resolve;
            } else {
                resolveManual = resolve;
            }
        });
    };

    const pollTask = scheduled[scheduled.length - 1];
    pollTask.fn();
    await settle(10);
    assert.equal(calls.length, 1);
    assert.equal(calls[0].force, '0', 'background auto-refresh sends force=0');

    const refreshBtn = storeCard.querySelector('.oyiso-store-refresh');
    assert.equal(refreshBtn.disabled, false, 'manual refresh button stays clickable during silent poll');
    refreshBtn.click();
    await settle(10);

    assert.equal(calls.length, 2, 'manual click immediately triggers force=1 request instead of being silently dropped');
    assert.equal(calls[0].aborted, true, 'in-flight silent poll is aborted when manual refresh begins');
    assert.equal(calls[1].force, '1', 'manual refresh sends force=1');
    assert.equal(refreshBtn.disabled, true, 'refresh button enters loading state for manual request');

    // Late resolution of superseded silent response must be ignored
    const basePosts = {
        updatedAt: '13:05:42',
        published: 10,
        draft: 0,
        pending: 0,
        scheduled: 0,
        pendingComments: 0,
        commentsDisabled: false,
        viewsEnabled: true,
        viewsTotal: 500,
        viewsTotalFormatted: '500',
        views7d: 120,
        views7dFormatted: '120',
        viewsAnalytics: {
            weeks12: { rangeSpan: '近 12 周 · 09/28 – 12/17', cumulative: false, points: [], totalViews: 410, totalViewsFormatted: '410', activeItems: 4, ranking: [], rankingTotal: 0, nextOffset: 0, hasMore: false },
        },
        links: {},
    };
    resolveSilent({
        ok: true,
        status: 200,
        async json() {
            return {
                success: true,
                data: {
                    overview: {
                        woocommerceActive: true,
                        badges: {},
                        alerts: [],
                        store: { currency: 'PLN', updatedAt: '13:00:05', analytics: { weeks12: { rangeSpan: '近 12 周 · 09/28 – 12/17', cumulative: false, points: [], totalRevenue: 1, totalRevenueFormatted: '1,00 zł', totalOrders: 1, aovFormatted: '1,00 zł', totalQty: 1, topProducts: [] } }, queue: { processing: 0, onHold: 0, pending: 0, actionable: 0 }, catalog: { published: 10, outOfStock: 0, lowStock: 0 }, links: {} },
                        posts: basePosts,
                    },
                },
            };
        },
    });
    await settle(10);
    assert.equal(refreshBtn.disabled, true, 'aborted silent finally-block does not clear active manual loading state');

    // Manual response completes cleanly, updates UI and shows success toast
    resolveManual({
        ok: true,
        status: 200,
        async json() {
            return {
                success: true,
                data: {
                    overview: {
                        woocommerceActive: true,
                        badges: {},
                        alerts: [],
                        store: { currency: 'PLN', updatedAt: '13:05:42', analytics: { weeks12: { rangeSpan: '近 12 周 · 09/28 – 12/17', cumulative: false, points: [], totalRevenue: 8888, totalRevenueFormatted: '8 888,00 zł', totalOrders: 50, aovFormatted: '177,76 zł', totalQty: 99, topProducts: [] } }, queue: { processing: 0, onHold: 0, pending: 0, actionable: 0 }, catalog: { published: 10, outOfStock: 0, lowStock: 0 }, links: {} },
                        posts: basePosts,
                    },
                },
            };
        },
    });
    await settle(30);

    assert.equal(refreshBtn.disabled, false, 'manual refresh finishes and re-enables button');
    assert.ok(storeCard.textContent.includes('13:05:42'), 'overview timestamp reflects fresh manual response');
    assert.ok(storeCard.querySelector('[data-metric="revenue"]').textContent.includes('8 888,00 zł'));
    assert.match(f.document.body.textContent, /已刷新商店与模块数据/);
});

test('TelegramNotifyChannelTestWidget sends per-channel token/secret_ref and chat_ids and renders recipient results', async t => {
    const f = createFixture(t, {
        extraFields: [
            {
                key: 'oyiso-setting-tg-channels',
                id: 'telegram_channels',
                name: 'oyiso[woo_notify_channels][telegram_channels]',
                type: 'group',
                title: 'Telegram 渠道',
                button_title: '添加渠道',
                accordion_title_prefix: 'Telegram 渠道',
                accordion_title_by: ['name'],
                value: [
                    {
                        enabled: true,
                        name: '默认 Telegram',
                        bot_token: '',
                        __has_secret_bot_token: true,
                        __masked_bot_token: '••••NOPP',
                        __secret_ref_bot_token: 'abcdef0123456789abcdef01',
                        chat_ids: "7997698960\n-1001234567890",
                    },
                ],
                fields: [
                    { id: 'enabled', type: 'switcher', title: '启用', default: false },
                    { id: 'name', type: 'text', title: '名称', default: 'Telegram 群组' },
                    { id: 'bot_token', type: 'text', title: 'Bot Token', class: 'oyiso-secret-field' },
                    { id: 'chat_ids', type: 'textarea', title: '接收者 Chat ID', after_widget: 'telegram-notify-channel-test' },
                ],
            },
        ],
        extraHtml: `
            <div class="oyiso-setting" data-setting-id="telegram_channels">
                <div class="oyiso-setting-body"><div data-setting-control="oyiso-setting-tg-channels"></div></div>
            </div>
        `,
    });
    await settle(40);

    f.window.oyisoTgTest = {
        ajaxUrl: '/wp-admin/admin-ajax.php',
        nonce: 'tg-nonce-1',
        labels: { sending: '发送中…', recipientSuccess: '发送成功' },
    };

    const itemHeader = f.document.querySelector('[data-setting-id="telegram_channels"] .oyiso-setting-group-trigger');
    assert.ok(itemHeader, 'group item renders');
    itemHeader.click();
    await settle(40);

    let captured = null;
    f.window.fetch = async (_url, init) => {
        captured = new URLSearchParams(String(init?.body || ''));
        return {
            ok: true,
            status: 200,
            async json() {
                return {
                    success: true,
                    data: {
                        status: 'partial',
                        message: '测试部分成功：1/2 个接收者发送成功，1 个失败',
                        results: [
                            { success: true, chat_id: '7997698960', message: 'OK' },
                            { success: false, chat_id: '-1001234567890', message: '找不到该 Chat ID' },
                        ],
                    },
                };
            },
        };
    };

    const testBtn = f.document.querySelector('[data-setting-id="telegram_channels"] .oyiso-tg-test-field button');
    assert.ok(testBtn, 'per-channel Telegram test button renders inside group item');
    testBtn.click();
    await settle(40);

    assert.equal(captured.get('action'), 'oyiso_tg_test_message');
    assert.equal(captured.get('token'), '');
    assert.equal(captured.get('secret_ref'), 'abcdef0123456789abcdef01');
    assert.equal(captured.get('chat_ids'), "7997698960\n-1001234567890");
    const statusBox = f.document.querySelector('[data-setting-id="telegram_channels"] .oyiso-tg-test-status');
    assert.ok(statusBox && statusBox.classList.contains('is-warning'), 'renders warning status box on partial result');
    assert.ok(statusBox.textContent.includes('7997698960：发送成功') && statusBox.textContent.includes('-1001234567890：找不到该 Chat ID'));
});

test('PluginCacheClearWidget clears caches via AJAX and no-reload save toggles admin bar root visibility', async t => {
    const f = createFixture(t, {
        extraFields: [
            {
                key: 'oyiso-setting-cache-clear',
                id: '',
                name: '',
                type: 'widget',
                widget: 'plugin-cache-clear',
                title: '插件缓存',
            },
        ],
        extraHtml: `
            <div class="oyiso-setting" data-setting-id="plugin_cache_clear">
                <div class="oyiso-setting-body"><div data-setting-control="oyiso-setting-cache-clear"></div></div>
            </div>
        `,
    });
    await settle(40);

    // Mount mock WP admin bar root item
    const barRoot = f.document.createElement('li');
    barRoot.id = 'wp-admin-bar-oyiso';
    f.document.getElementById('wpadminbar').appendChild(barRoot);

    f.window.oyisoGeneralSettings = {
        ajaxUrl: '/wp-admin/admin-ajax.php',
        nonce: 'cache-nonce-1',
    };

    let clearParams = null;
    f.window.fetch = async (_url, init) => {
        const params = new URLSearchParams(String(init?.body || ''));
        if (params.get('action') === 'oyiso_clear_plugin_cache') {
            clearParams = params;
            return {
                ok: true,
                status: 200,
                async json() {
                    return { success: true, data: { message: '已清除：概览统计缓存、商品目录缓存、更新检查缓存' } };
                },
            };
        }
        return {
            ok: true,
            status: 200,
            async json() {
                return {
                    success: true,
                    data: {
                        notice: '设置已保存',
                        errors: {},
                        overview: {
                            badges: {},
                            alerts: [],
                            adminBar: { menuVisible: false, productTable: { enabled: false, url: '' }, agentEnabled: false },
                        },
                    },
                };
            },
        };
    };

    const clearBtn = f.document.querySelector('[data-plugin-cache-clear]');
    assert.ok(clearBtn, 'PluginCacheClearWidget renders clear button');
    clearBtn.click();
    await settle(40);

    assert.equal(clearParams?.get('action'), 'oyiso_clear_plugin_cache');
    assert.equal(clearParams?.get('nonce'), 'cache-nonce-1');
    assert.match(f.document.body.textContent, /已清除：概览统计缓存/);

    // Triggering a save whose overview reports adminBar.menuVisible=false immediately hides #wp-admin-bar-oyiso
    const toggle = f.document.querySelector('[data-setting-id="oyiso_wc_checkout_maintenance_enabled"] [role="switch"]');
    toggle.click();
    await settle();
    const saveBtn = f.document.querySelector('.oyiso-settings-save');
    saveBtn.click();
    await settle(40);
    assert.equal(barRoot.hidden, true, 'admin bar root item hides immediately when menuVisible becomes false');
});

test('Admin accent picker live-previews custom CSS vars on root, clears on default/revert, and syncs storefront brand defaults on save', async t => {
    const f = createFixture(t, {
        extraFields: [
            {
                key: 'oyiso-setting-admin-accent-color',
                id: 'oyiso_admin_accent_color',
                name: 'oyiso[oyiso_admin_accent_color]',
                type: 'widget',
                widget: 'admin-accent',
                title: '后台强调色',
                value: '#3858e9',
                default: '#3858e9',
                widget_data: {
                    channel: 'admin-accent',
                    default: '#3858e9',
                    presets: [
                        { color: '#3858e9', label: '钴蓝' },
                        { color: '#e11d48', label: '绯红' },
                    ],
                },
            },
            {
                key: 'oyiso-setting-swatch-accent',
                id: 'accent_color',
                name: 'oyiso[oyiso_wc_variation_swatches_options][accent_color]',
                type: 'widget',
                widget: 'color-picker',
                title: '强调色',
                value: '#111827',
                default: '#3858e9',
                widget_data: {
                    channel: 'swatches',
                    followable: true,
                    modeField: 'accent_mode',
                    mode: 'follow',
                    brandColor: '#3858e9',
                    default: '#3858e9',
                    presets: [
                        { color: '#111827', label: '曜石黑' },
                        { color: '#e11d48', label: '绯红' },
                    ],
                },
            },
        ],
        extraHtml: `
            <div class="oyiso-setting" data-setting-id="oyiso_admin_accent_color">
                <div class="oyiso-setting-body"><div data-setting-control="oyiso-setting-admin-accent-color"></div></div>
            </div>
            <div class="oyiso-setting" data-setting-id="swatch_accent_wrap">
                <div class="oyiso-setting-body"><div data-setting-control="oyiso-setting-swatch-accent"></div></div>
            </div>
        `,
    });
    await settle(40);

    const rootStyle = f.document.documentElement.style;
    assert.equal(rootStyle.getPropertyValue('--oyiso-custom-primary'), '', 'default cobalt leaves --oyiso-custom-primary unset');

    // Click crimson preset in admin accent color widget directly
    const crimsonBtn = f.document.querySelector('[data-setting-id="oyiso_admin_accent_color"] [data-oyiso-maintenance-color="#e11d48"]');
    assert.ok(crimsonBtn, 'crimson preset exists');
    crimsonBtn.click();
    await settle(40);
    assert.equal(rootStyle.getPropertyValue('--oyiso-custom-primary'), '#e11d48', 'picking preset updates --oyiso-custom-primary live');
    assert.equal(rootStyle.getPropertyValue('--oyiso-custom-primary-soft'), 'rgba(225, 29, 72, 0.1)', 'picking preset updates soft alpha var live');

    // Click revert button -> clears custom CSS vars back to default cobalt
    const revertBtn = f.document.querySelector('.oyiso-settings-revert');
    assert.ok(revertBtn, 'revert button is visible when dirty');
    revertBtn.click();
    await settle(40);
    assert.equal(rootStyle.getPropertyValue('--oyiso-custom-primary'), '', 'reverting clears --oyiso-custom-primary back to default');

    // Re-apply crimson + mock save returning synced storefront brand color + default
    crimsonBtn.click();
    await settle(30);

    f.window.fetch = async () => ({
        ok: true,
        status: 200,
        async json() {
            return {
                success: true,
                data: {
                    notice: '设置已保存',
                    errors: {},
                    storefront_brand_accent: '#e11d48',
                    synced_options: {
                        oyiso_wc_variation_swatches_options: { accent_mode: 'follow', accent_color: '#e11d48' },
                    },
                    storefront_accent_defaults: {
                        'oyiso[oyiso_wc_variation_swatches_options][accent_color]': '#e11d48',
                    },
                },
            };
        },
    });
    const saveBtn = f.document.querySelector('.oyiso-settings-save');
    saveBtn.click();
    await settle(50);

    const swatchWrap = f.document.querySelector('[data-setting-control="oyiso-setting-swatch-accent"] .oyiso-maintenance-accent-widget');
    const swatchColorInput = f.document.querySelector('[name="oyiso[oyiso_wc_variation_swatches_options][accent_color]"]');
    const swatchModeInput = f.document.querySelector('[name="oyiso[oyiso_wc_variation_swatches_options][accent_mode]"]');
    assert.equal(swatchModeInput?.value, 'follow', 'followable storefront accent defaults to follow mode');
    assert.equal(swatchWrap?.querySelector('[data-oyiso-follow-color]')?.getAttribute('data-oyiso-follow-color'), '#e11d48', 'save updates follow chip brand color live without reload');
    assert.equal(swatchColorInput?.dataset?.oyisoEffectiveAccent, '#e11d48', 'effective accent reflects updated global brand color in follow mode');
    assert.equal(swatchWrap?.querySelector('.oyiso-accent-custom-drawer')?.getAttribute('data-open'), 'false', 'custom palette stays collapsed in follow mode');

    // Switch storefront module accent to custom mode -> expands drawer and broadcasts custom accent
    const customModeBtn = [...swatchWrap.querySelectorAll('button')].find(btn => btn.textContent.includes('自定义'));
    assert.ok(customModeBtn, 'storefront accent widget renders 自定义 mode toggle');
    customModeBtn.click();
    await settle(40);
    assert.equal(swatchModeInput?.value, 'custom', 'clicking 自定义 updates hidden accent_mode input');
    assert.equal(swatchWrap?.querySelector('.oyiso-accent-custom-drawer')?.getAttribute('data-open'), 'true', 'custom palette drawer opens smoothly in custom mode');
    const swatchResetBtn = f.document.querySelector('[data-setting-control="oyiso-setting-swatch-accent"] [data-oyiso-color-reset]');
    assert.equal(swatchResetBtn?.disabled, true, 'storefront accent reset button recognizes new global brand color as default');
});

test('SettingsSegmentedTabs updates left/right fade masks, converts wheel scroll smoothly, centers selected tab, and stacks settings on narrow containers', async t => {
    const f = createFixture(t, {
        extraHtml: `
            <div id="seg-overflow-bar" class="oyiso-settings-tabbar"></div>
            <div class="oyiso-settings-tab-panels" data-settings-tab-panels="seg-overflow-bar">
                <div class="oyiso-settings-tab-content" data-settings-tab="seg-overflow-bar" data-tab-index="0">P0</div>
                <div class="oyiso-settings-tab-content" data-settings-tab="seg-overflow-bar" data-tab-index="1" hidden>P1</div>
                <div class="oyiso-settings-tab-content" data-settings-tab="seg-overflow-bar" data-tab-index="2" hidden>P2</div>
                <div class="oyiso-settings-tab-content" data-settings-tab="seg-overflow-bar" data-tab-index="3" hidden>P3</div>
                <div class="oyiso-settings-tab-content" data-settings-tab="seg-overflow-bar" data-tab-index="4" hidden>P4</div>
            </div>
        `,
        extraTabs: [
            {
                key: 'seg-overflow-bar',
                titles: ['点击验证', '滑块验证', '输入验证码', '算术验证码', '更多方式'],
            },
        ],
    });
    await settle();

    const list = f.document.querySelector('#seg-overflow-bar .oyiso-segmented');
    assert.ok(list, 'segmented tablist mounted inside shell');
    assert.ok(list.closest('.oyiso-segmented-shell'), 'tablist wrapped in rounded shell preserving crisp edges');

    // Simulate horizontal overflow (clientWidth=200, scrollWidth=500) and tab layout metrics
    let scrollLeftVal = 0;
    Object.defineProperties(list, {
        clientWidth: { configurable: true, get: () => 200 },
        scrollWidth: { configurable: true, get: () => 500 },
        scrollLeft: {
            configurable: true,
            get: () => scrollLeftVal,
            set: v => { scrollLeftVal = Math.max(0, Math.min(300, Number(v) || 0)); },
        },
    });
    const tabs = [...list.querySelectorAll('.oyiso-segmented-item')];
    tabs.forEach((tab, idx) => {
        Object.defineProperties(tab, {
            offsetLeft: { configurable: true, get: () => idx * 100 },
            offsetWidth: { configurable: true, get: () => 96 },
        });
    });

    // At scrollLeft=0: only right fade is active
    list.dispatchEvent(new f.window.Event('scroll'));
    assert.equal(list.getAttribute('data-fade-left'), null, 'no left fade at start');
    assert.equal(list.getAttribute('data-fade-right'), 'true', 'right fade active when overflowing right');

    // Vertical mouse wheel over overflowing tablist converts to horizontal scroll and prevents default
    const wheelDown = new f.window.WheelEvent('wheel', { deltaY: 120, bubbles: true, cancelable: true });
    list.dispatchEvent(wheelDown);
    assert.equal(wheelDown.defaultPrevented, true, 'wheel over overflowing tablist prevents page scroll');
    await settle(160);
    assert.ok(scrollLeftVal > 0, 'wheel scrolled tablist horizontally');
    assert.equal(list.getAttribute('data-fade-left'), 'true', 'left fade activates once scrolled right');
    assert.equal(list.getAttribute('data-fade-right'), 'true', 'right fade stays active in middle');

    // Clicking tab index 3 (offsetLeft=300, width=96 -> center 348 -> target scrollLeft=248) smoothly centers it
    tabs[3].click();
    await settle(340);
    assert.ok(Math.abs(scrollLeftVal - 248) <= 2, `expected active tab centered near 248, got ${scrollLeftVal}`);

    // At right boundary, wheelDown passes through without preventDefault
    scrollLeftVal = 300;
    list.dispatchEvent(new f.window.Event('scroll'));
    assert.equal(list.getAttribute('data-fade-right'), null, 'right fade clears at end');
    const wheelAtEnd = new f.window.WheelEvent('wheel', { deltaY: 80, bubbles: true, cancelable: true });
    list.dispatchEvent(wheelAtEnd);
    assert.equal(wheelAtEnd.defaultPrevented, false, 'wheel at right boundary passes through to page scroll');

    // CSS contract: segmented fade masks, early drawer float (<=1020px), & narrow top-bottom stacking breakpoint exist
    const settingsCss = fs.readFileSync(path.join(repo, 'src/admin/assets/settings.css'), 'utf8');
    assert.match(settingsCss, /@property --oyiso-seg-fade-left/);
    assert.match(settingsCss, /\.oyiso-segmented\[data-fade-left="true"\]/);
    assert.match(settingsCss, /@container oyiso-settings \(max-width:\s*1120px\)[\s\S]*?\.oyiso-setting\s*\{[\s\S]*?grid-template-columns:\s*minmax\(0,\s*1fr\)/);
    assert.match(settingsCss, /@container oyiso-settings \(max-width:\s*1020px\)[\s\S]*?\.oyiso-settings-nav\s*\{[\s\S]*?display:\s*none;/);
});

test('ContentViewMetricsClearWidget confirms before clearing post type view data and updates count', async t => {
    const f = createFixture(t, {
        extraFields: [
            {
                key: 'oyiso-setting-view-clear-product',
                id: 'oyiso_content_view_metrics_product_clear',
                name: '',
                type: 'widget',
                widget: 'content-view-metrics-clear',
                title: '清除数据',
                widget_data: {
                    postType: 'product',
                    label: '商品',
                    count: 18,
                    ajaxUrl: '/wp-admin/admin-ajax.php',
                    action: 'oyiso_content_view_metrics_clear_type',
                    nonce: 'view-clear-nonce',
                },
            },
        ],
        extraHtml: `
            <div class="oyiso-setting" data-setting-id="oyiso_content_view_metrics_product_clear">
                <div class="oyiso-setting-body"><div data-setting-control="oyiso-setting-view-clear-product"></div></div>
            </div>
        `,
    });
    await settle(40);

    const btn = f.document.querySelector('[data-view-metrics-clear="product"]');
    assert.ok(btn, 'renders clear button for product view metrics');
    assert.equal(btn.disabled, false);
    assert.match(f.document.querySelector('.oyiso-view-clear-widget').textContent, /18 条商品/);

    const confirmCalls = [];
    let confirmResult = false;
    f.window.oyisoSettingsConfirm = async opts => {
        confirmCalls.push(opts);
        return confirmResult;
    };

    const requests = [];
    f.window.fetch = async (_url, init) => {
        const params = new URLSearchParams(String(init?.body || ''));
        requests.push(params);
        return {
            ok: true,
            status: 200,
            async json() {
                return { success: true, data: { cleared: 18, count: 0, message: '已清除 18 条商品浏览量数据。' } };
            },
        };
    };

    // Cancel confirmation -> no AJAX request sent
    btn.click();
    await settle(30);
    assert.equal(confirmCalls.length, 1);
    assert.equal(confirmCalls[0].danger, true);
    assert.equal(requests.length, 0);

    // Accept confirmation -> sends AJAX, resets count to 0, disables button, shows toast
    confirmResult = true;
    btn.click();
    await settle(40);
    assert.equal(requests.length, 1);
    assert.equal(requests[0].get('action'), 'oyiso_content_view_metrics_clear_type');
    assert.equal(requests[0].get('nonce'), 'view-clear-nonce');
    assert.equal(requests[0].get('post_type'), 'product');
    assert.equal(btn.disabled, true);
    assert.match(f.document.querySelector('.oyiso-view-clear-widget').textContent, /当前暂无商品浏览数据/);
    assert.match(f.document.body.textContent, /已清除 18 条商品浏览量数据/);
});

test('SettingsTooltip with allowWhenDisabled renders tooltip for disabled buttons without remounting', async t => {
    const f = createFixture(t, {
        extraFields: [
            {
                key: 'oyiso-setting-disabled-tip-accent',
                id: 'oyiso_disabled_tip_accent',
                name: 'oyiso[oyiso_disabled_tip_accent]',
                type: 'widget',
                widget: 'admin-accent',
                title: '后台强调色',
                default: '#3858e9',
                value: '#3858e9',
                widget_data: {
                    default: '#3858e9',
                    presets: [
                        { color: '#3858e9', label: '经典蓝' },
                        { color: '#e11d48', label: '玫瑰红' },
                    ],
                },
            },
        ],
        extraHtml: `
            <div class="oyiso-setting" data-setting-id="oyiso_disabled_tip_accent">
                <div class="oyiso-setting-body"><div data-setting-control="oyiso-setting-disabled-tip-accent"></div></div>
            </div>
        `,
    });
    await settle(40);

    const resetBtn = f.document.querySelector('[data-setting-control="oyiso-setting-disabled-tip-accent"] [data-oyiso-color-reset]');
    assert.ok(resetBtn, 'renders accent reset button');
    assert.equal(resetBtn.disabled, true, 'reset button starts disabled at default color');
    const wrapper = resetBtn.closest('.oyiso-tooltip-disabled-trigger');
    assert.ok(wrapper, 'disabled tooltip trigger wrapper surrounds reset button');
    assert.equal(wrapper.getAttribute('tabindex'), '0', 'wrapper is keyboard focusable when button is disabled');

    wrapper.focus();
    await settle(30);
    const tooltip = f.document.querySelector('.oyiso-settings-tooltip');
    assert.ok(tooltip, 'focusing disabled tooltip wrapper opens SettingsTooltip');
    assert.match(tooltip.textContent, /已是默认颜色/);

    // Switching color enables the button without unmounting/remounting the same DOM node
    const roseBtn = f.document.querySelector('[data-setting-control="oyiso-setting-disabled-tip-accent"] [data-oyiso-maintenance-color="#e11d48"]');
    roseBtn.click();
    await settle(30);
    assert.equal(resetBtn.isConnected, true, 'reset button preserves DOM identity when disabled toggles');
    assert.equal(resetBtn.disabled, false);
    assert.equal(wrapper.getAttribute('tabindex'), null);
});

test('PostProductCardsTemplate diff shows localized template/theme labels and preview syncs on revert', async t => {
    const f = createFixture(t, {
        extraFields: [
            {
                key: 'oyiso-setting-ppc-tpl',
                id: 'template',
                name: 'oyiso[oyiso_wc_post_product_cards_options][template]',
                type: 'widget',
                widget: 'post-product-cards-template',
                title: '卡片模板与外观',
                default: 'editorial',
                value: 'editorial',
                widget_data: {
                    channel: 'post-product-cards',
                    default: 'editorial',
                    theme: 'light',
                    accent: '#3858e9',
                    templates: [
                        { id: 'editorial', label: '横版推荐' },
                        { id: 'showcase', label: '橱窗网格' },
                    ],
                },
            },
            {
                key: 'oyiso-setting-ppc-preview',
                id: 'ppc_preview',
                name: '',
                type: 'widget',
                widget: 'post-product-cards-preview',
                title: '实时预览',
                widget_data: {
                    channel: 'post-product-cards',
                    settingsRoot: 'oyiso[oyiso_wc_post_product_cards_options]',
                    templates: ['editorial', 'showcase'],
                    defaults: { template: 'editorial', theme: 'light', accent: '#3858e9' },
                    initial: { template: 'editorial', theme: 'light', accent: '#3858e9' },
                    samples: [{ id: 1, title: 'Sample Vape', price: '$19', image: '' }],
                },
            },
        ],
        extraHtml: `
            <div class="oyiso-setting" data-setting-id="template">
                <div class="oyiso-setting-body"><div data-setting-control="oyiso-setting-ppc-tpl"></div></div>
            </div>
            <div class="oyiso-setting" data-setting-id="ppc_preview">
                <div class="oyiso-setting-body"><div data-setting-control="oyiso-setting-ppc-preview"></div></div>
            </div>
        `,
    });
    await settle(40);

    const showcaseBtn = f.document.querySelector('[data-setting-control="oyiso-setting-ppc-tpl"] [data-template-option="showcase"]');
    const darkBtn = f.document.querySelector('[data-setting-control="oyiso-setting-ppc-tpl"] [data-theme-option="dark"]');
    showcaseBtn.click();
    darkBtn.click();
    await settle(50);

    const previewCard = f.document.querySelector('[data-oyiso-ppc-preview] [data-template]');
    assert.equal(previewCard?.getAttribute('data-template'), 'showcase');
    assert.equal(previewCard?.getAttribute('data-theme'), 'dark');

    // Open unsaved badge popover and check localized diff label
    const badge = f.document.querySelector('.oyiso-settings-unsaved-trigger');
    assert.ok(badge, 'unsaved badge appears after changing template and theme');
    badge.click();
    await settle(40);
    const popoverText = f.document.querySelector('.oyiso-unsaved-popover')?.textContent || '';
    assert.match(popoverText, /横版推荐 · 浅色/);
    assert.match(popoverText, /橱窗网格 · 深色/);

    // Revert single item and verify live preview restores editorial + light
    const revertBtn = f.document.querySelector('.oyiso-unsaved-item-revert');
    assert.ok(revertBtn, 'single-item revert button exists');
    revertBtn.click();
    await settle(60);
    const revertedPreview = f.document.querySelector('[data-oyiso-ppc-preview] [data-template]');
    assert.equal(revertedPreview?.getAttribute('data-template'), 'editorial');
    assert.equal(revertedPreview?.getAttribute('data-theme'), 'light');
});

test('Settings audit CSS and PHP contracts stay intact across stylesheets', () => {
    const settingsCss = fs.readFileSync(path.join(repo, 'src/admin/assets/settings.css'), 'utf8');
    const filesCss = fs.readFileSync(path.join(repo, 'src/ai-agent/assets/files.css'), 'utf8');
    const mcpCss = fs.readFileSync(path.join(repo, 'src/ai-agent/assets/mcp-settings.css'), 'utf8');
    const modelCss = fs.readFileSync(path.join(repo, 'src/ai-agent/assets/model-settings.css'), 'utf8');
    const archiveCss = fs.readFileSync(path.join(repo, 'src/notifications/order-email-html/assets/archive-manager.css'), 'utf8');
    const checkoutCss = fs.readFileSync(path.join(repo, 'src/plugin-extensions/woocommerce-checkout-maintenance/assets/checkout-maintenance.css'), 'utf8');
    const restApiPhp = fs.readFileSync(path.join(repo, 'src/admin/rest-api-docs.php'), 'utf8');
    const restApiCss = fs.readFileSync(path.join(repo, 'src/admin/assets/rest-api-docs.css'), 'utf8');

    assert.match(settingsCss, /--oyiso-form-content-max:\s*1200px;/);
    assert.match(settingsCss, /\.oyiso-settings-section\s*\{[^}]*--oyiso-field-width:\s*100%;[^}]*max-inline-size:\s*var\(--oyiso-form-content-max\);[^}]*margin-inline:\s*auto;/);
    assert.doesNotMatch(settingsCss, /\.oyiso-settings-section\s*\{[^}]*inline-size:\s*100%;/);
    assert.match(settingsCss, /\.oyiso-settings-section:is\([\s\S]*?\[data-section-id="overview"\][\s\S]*?\[data-section-id="code-analytics\/custom-code"\][\s\S]*?\[data-section-id="ai-agent\/agent-model"\][\s\S]*?\[data-section-id="rest-api"\][\s\S]*?\[data-section-id="mcp-server"\][\s\S]*?\)\s*\{[^}]*--oyiso-field-width:\s*840px;[^}]*max-inline-size:\s*none;\s*\}/);
    assert.match(settingsCss, /\.oyiso-captcha-preview-widget\s*\{[^}]*max-inline-size:\s*var\(--oyiso-field-width,\s*100%\);/);
    assert.match(settingsCss, /\.oyiso-ppc-template-widget\s*\{[^}]*max-width:\s*var\(--oyiso-field-width,\s*100%\);/);
    assert.match(settingsCss, /\.oyiso-ppc-preview-wrap\s*\{[^}]*max-width:\s*var\(--oyiso-field-width,\s*100%\);/);
    assert.match(settingsCss, /\.oyiso-views-ranking-rank\[data-top="1"\]\s*\{[^}]*var\(--oyiso-color-primary/);
    assert.match(settingsCss, /\.oyiso-views-ranking-bar-fill\s*\{[^}]*var\(--oyiso-color-primary/);
    assert.doesNotMatch(settingsCss, /\.oyiso-views-ranking-bar-fill\s*\{[^}]*#3858e9/);
    assert.match(settingsCss, /:where\(\.oyiso-settings,\s*\.oyiso-settings-drawer\)\s+a\s*\{\s*transition-property:\s*color,\s*border-color;\s*\}/);
    assert.match(settingsCss, /\.oyiso-views-ranking-title\s*\{[^}]*transition:\s*color\s+150ms\s+ease;/);
    assert.match(settingsCss, /\.button\.oyiso-button-danger:not\(:disabled,\s*\.disabled\)/);
    assert.match(settingsCss, /@container oyiso-overview \(max-width:\s*520px\)[\s\S]*?\.oyiso-store-metrics:not\(\[data-columns="3"\]\)/);
    assert.match(settingsCss, /@container oyiso-settings \(max-width:\s*760px\)[\s\S]*?\.oyiso-dependent-disclosure-panel \.oyiso-settings-nested-panel > \.oyiso-setting/);
    assert.match(filesCss, /\.oyiso-agent-files-table table:has\(\.oyiso-table-empty-cell\) thead\s*\{\s*display:\s*none;/);
    assert.match(mcpCss, /\.oyiso-agent-mcp-table > thead > tr > th:nth-child\(4\)\s*\{\s*width:\s*120px;/);
    assert.match(mcpCss, /\.oyiso-agent-permissions-table > thead > tr > th:last-child\s*\{\s*width:\s*156px;/);
    assert.match(mcpCss, /\.oyiso-agent-plugin-partial\s*\{\s*white-space:\s*nowrap;/);
    assert.match(modelCss, /@media \(prefers-reduced-motion:\s*reduce\)/);
    assert.ok(
        archiveCss.lastIndexOf('@media (prefers-reduced-motion: reduce)') > archiveCss.lastIndexOf('@media (max-width: 782px)'),
        'archive-manager.css places reduced-motion override after mobile media query'
    );
    assert.match(checkoutCss, /\.oyiso-accent-divider\s*\{\s*display:\s*none;/);
    assert.match(restApiPhp, /'oyiso-settings'[\s\S]*?\},\s*25\);/);
    assert.match(restApiCss, /\.oyiso-settings \.oyiso-rest-api-docs \.button\.oyiso-mcp-adapter-btn\.is-active/);
});

test('save submits only modified top-level fields, keeps code_editor files paired, and surfaces clear WAF 403 notice', async t => {
    const f = createFixture(t, {
        extraMenu: [{
            id: 'code-analytics',
            title: '代码与统计',
            pages: [{ id: 'code-analytics/custom-code', title: '自定义代码' }],
        }],
        extraFields: [
            {
                key: 'oyiso-setting-code-head',
                id: 'oyiso_custom_code_head',
                name: 'oyiso[oyiso_custom_code_head]',
                type: 'code_editor',
                title: 'Head 自定义代码',
                value: '<script>window.__oyiso_ga = 1;</script>',
                files_name: 'oyiso[oyiso_custom_code_head_files]',
                files_value: [{ id: 'f1', name: 'ga.html', enabled: true, content: '<script>window.__oyiso_ga = 1;</script>' }],
                settings: {
                    multiFile: true,
                    filesOption: 'oyiso_custom_code_head_files',
                    filename: 'head.html',
                },
            },
        ],
        extraSections: `
            <section class="oyiso-settings-section" data-section-id="code-analytics/custom-code" hidden>
                <div class="oyiso-settings-block">
                    <div class="oyiso-setting" data-setting-id="oyiso_custom_code_head">
                        <div class="oyiso-setting-body">
                            <div data-setting-control="oyiso-setting-code-head"></div>
                        </div>
                    </div>
                </div>
            </section>
        `,
    });
    await settle(60);

    const requests = [];
    let failWithWaf403 = false;
    f.window.fetch = async (_url, init) => {
        const params = new URLSearchParams(String(init?.body || ''));
        requests.push({
            operation: params.get('operation'),
            rawSettings: params.get('settings') || '',
            settings: JSON.parse(params.get('settings') || '{}'),
        });
        if (failWithWaf403) {
            return {
                ok: false,
                status: 403,
                async json() { throw new SyntaxError('Unexpected token < in JSON'); },
            };
        }
        return {
            ok: true,
            status: 200,
            async json() {
                return { success: true, data: { notice: '设置已保存', errors: {} } };
            },
        };
    };

    // Toggle only an unrelated switch on checkout-shipping.
    const switchBtn = f.document.querySelector('#oyiso-setting-2');
    assert.ok(switchBtn);
    switchBtn.click();
    await settle(40);

    const saveBtn = f.document.querySelector('.oyiso-settings-save');
    assert.ok(saveBtn && !saveBtn.disabled, 'save button should be enabled after toggling switch');
    saveBtn.click();
    await settle(80);

    assert.equal(requests.length, 1);
    assert.deepEqual(requests[0].settings, { oyiso_wc_checkout_maintenance_enabled: '1' });
    assert.doesNotMatch(requests[0].rawSettings, /<script>/i, 'untouched custom code must not be submitted when saving another page');
    assert.equal('oyiso_custom_code_head' in requests[0].settings, false);
    assert.equal('oyiso_custom_code_head_files' in requests[0].settings, false);
    assert.equal('oyiso_wc_shipping_maintenance_rules' in requests[0].settings, false);

    // Modifying code_editor files submits both main code option and filesOption paired together.
    const filesInput = f.document.querySelector('input[name="oyiso[oyiso_custom_code_head_files]"]');
    assert.ok(filesInput, 'multi-file code_editor hidden files input should exist');
    filesInput.value = JSON.stringify([{ id: 'f1', name: 'ga.html', enabled: true, content: '<script>window.__oyiso_ga = 2;</script>' }]);
    filesInput.dispatchEvent(new f.window.Event('change', { bubbles: true }));
    await settle(40);
    saveBtn.click();
    await settle(80);

    assert.equal(requests.length, 2);
    assert.equal('oyiso_custom_code_head' in requests[1].settings, true, 'main code option must stay paired with filesOption');
    assert.equal('oyiso_custom_code_head_files' in requests[1].settings, true);
    assert.equal('oyiso_wc_checkout_maintenance_enabled' in requests[1].settings, false);
    assert.equal('oyiso_wc_shipping_maintenance_rules' in requests[1].settings, false);

    // Non-JSON HTTP 403 surfaces WAF-specific error message instead of generic HTTP 403 text.
    failWithWaf403 = true;
    switchBtn.click();
    await settle(40);
    saveBtn.click();
    await settle(80);

    assert.equal(requests.length, 3);
    const toastText = f.document.body.textContent || '';
    assert.match(toastText, /防火墙|WAF/);
    assert.match(toastText, /HTTP 403/);
});

test('GroupField animated delete triggers unsaved badge, single-item revert restores rule, and save sends empty delta', async t => {
    const f = createFixture(t);
    await settle(60);

    assert.equal(f.document.querySelectorAll('.oyiso-setting-group-item').length, 1);
    assert.equal(f.document.querySelector('.oyiso-settings-unsaved-trigger'), null);

    // Click trash button on the only rule and wait for animated exit completion (280ms fallback).
    const deleteBtn = f.document.querySelector('.oyiso-setting-group-item [aria-label="删除规则"]');
    assert.ok(deleteBtn, 'delete rule button should exist');
    deleteBtn.click();
    await settle(340);

    assert.equal(f.document.querySelectorAll('.oyiso-setting-group-item').length, 0);
    const unsavedBadge = f.document.querySelector('.oyiso-settings-unsaved-trigger');
    assert.ok(unsavedBadge, 'unsaved badge must appear immediately after animated rule deletion');
    const saveBtn = f.document.querySelector('.oyiso-settings-save');
    assert.ok(saveBtn && !saveBtn.disabled, 'save button must activate after deleting rule');

    // Open unsaved popover and revert the deleted rule.
    unsavedBadge.click();
    await settle(40);
    const popoverText = f.document.querySelector('.oyiso-unsaved-popover')?.textContent || '';
    assert.match(popoverText, /1 条/);
    assert.match(popoverText, /0 条/);
    const revertBtn = f.document.querySelector('.oyiso-unsaved-item-revert');
    assert.ok(revertBtn, 'single-item revert button must be present');
    revertBtn.click();
    await settle(80);

    assert.equal(f.document.querySelectorAll('.oyiso-setting-group-item').length, 1, 'reverting must restore the deleted rule');
    assert.equal(f.document.querySelector('.oyiso-settings-unsaved-trigger'), null, 'dirty badge clears after reverting');

    // Delete again and save — verify only the cleared group option is submitted.
    const requests = [];
    f.window.fetch = async (_url, init) => {
        const params = new URLSearchParams(String(init?.body || ''));
        requests.push(JSON.parse(params.get('settings') || '{}'));
        return {
            ok: true,
            status: 200,
            async json() {
                return { success: true, data: { notice: '设置已保存', errors: {} } };
            },
        };
    };
    f.document.querySelector('.oyiso-setting-group-item [aria-label="删除规则"]').click();
    await settle(340);
    f.document.querySelector('.oyiso-settings-save').click();
    await settle(80);

    assert.equal(requests.length, 1);
    assert.deepEqual(requests[0], { oyiso_wc_shipping_maintenance_rules: '' });
});

test('SecretInput reveals saved secret on demand without dirtying form, edits cleanly, and RenderServiceCheck works with saved key', async t => {
    const f = createFixture(t, {
        extraFields: [
            {
                key: 'oyiso-setting-render-key',
                id: 'woo_new_order_email_render_api_key',
                name: 'oyiso[woo_new_order_email_render_api_key]',
                type: 'text',
                title: '渲染服务 API Key',
                class: 'oyiso-secret-field',
                value: '',
                has_secret: true,
                masked_hint: '••••2oA6',
                attributes: { type: 'password' },
                after_widget: 'render-service-check',
            },
        ],
        extraHtml: `
            <div class="oyiso-setting" data-setting-id="woo_new_order_email_render_api_key">
                <div class="oyiso-setting-body">
                    <div data-setting-control="oyiso-setting-render-key"></div>
                </div>
            </div>
        `,
    });
    await settle(60);

    f.window.oyisoRenderServiceCheck = {
        ajaxUrl: '/wp-admin/admin-ajax.php',
        nonce: 'render-nonce-1',
        labels: { checking: '检测中…', error: '检测失败', keyMissing: '请先填写渲染服务 Key。' },
    };

    const calls = [];
    f.window.fetch = async (_url, init) => {
        const params = new URLSearchParams(String(init?.body || ''));
        const action = params.get('action');
        calls.push({ action, params: Object.fromEntries(params.entries()) });
        if (action === 'oyiso_reveal_secret') {
            return {
                ok: true,
                status: 200,
                async json() {
                    return { success: true, data: { value: 'sk-render-real-secret-2oA6' } };
                },
            };
        }
        if (action === 'oyiso_check_render_api_key') {
            return {
                ok: true,
                status: 200,
                async json() {
                    return { success: true, data: { message: '密钥正确，认证已通过，响应时间 42 ms。' } };
                },
            };
        }
        return {
            ok: true,
            status: 200,
            async json() {
                return { success: true, data: { notice: '设置已保存', errors: {} } };
            },
        };
    };

    // 1. Clicking 检测密钥正确性 works immediately when key is already saved (has_secret=true) without re-typing.
    const checkBtn = f.document.querySelector('#oyiso-check-render-api-key');
    assert.ok(checkBtn);
    checkBtn.click();
    await settle(60);
    assert.equal(calls.length, 1);
    assert.equal(calls[0].action, 'oyiso_check_render_api_key');
    assert.equal(calls[0].params.apiKey, '');

    // 2. Clicking eye button reveals saved secret on demand WITHOUT triggering unsaved state.
    const toggleBtn = f.document.querySelector('[data-setting-id="woo_new_order_email_render_api_key"] .oyiso-secret-toggle');
    const visibleInput = f.document.querySelector('[data-setting-id="woo_new_order_email_render_api_key"] .oyiso-secret-input input[type="password"]');
    assert.ok(toggleBtn && visibleInput);
    toggleBtn.click();
    await settle(60);

    assert.equal(calls.length, 2);
    assert.equal(calls[1].action, 'oyiso_reveal_secret');
    assert.equal(calls[1].params.field_path, 'woo_new_order_email_render_api_key');
    assert.equal(visibleInput.type, 'text');
    assert.equal(visibleInput.value, 'sk-render-real-secret-2oA6');
    assert.equal(f.document.querySelector('.oyiso-settings-unsaved-trigger'), null, 'revealing a saved secret must not mark the form dirty');

    // 3. Clicking eye button again hides it back cleanly without dirtying the form.
    toggleBtn.click();
    await settle(40);
    assert.equal(visibleInput.type, 'password');
    assert.equal(visibleInput.value, '');
    assert.equal(f.document.querySelector('.oyiso-settings-unsaved-trigger'), null);

    // 4. Revealing and then editing marks the form dirty and saves the edited secret.
    toggleBtn.click();
    await settle(60);
    assert.equal(visibleInput.value, 'sk-render-real-secret-2oA6');
    visibleInput.value = 'sk-render-updated-9999';
    visibleInput.dispatchEvent(new f.window.Event('input', { bubbles: true }));
    await settle(60);
    assert.ok(f.document.querySelector('.oyiso-settings-unsaved-trigger'), 'editing revealed secret must mark form dirty');

    const saveBtn = f.document.querySelector('.oyiso-settings-save');
    saveBtn.click();
    await settle(80);
    const saveCall = calls.find(c => c.action === 'oyiso_save');
    assert.ok(saveCall, 'save request should fire after editing revealed secret');
    assert.deepEqual(JSON.parse(saveCall.params.settings), { woo_new_order_email_render_api_key: 'sk-render-updated-9999' });
});

test('NotifyChannelPickerWidget live-syncs unified channels, tracks dirty diffs, reverts cleanly, and submits delta selections', async t => {
    const f = createFixture(t, {
        extraFields: [
            {
                key: 'oyiso-setting-wc-group',
                id: 'wecom_webhooks',
                name: 'oyiso[oyiso_notify_channels][wecom_webhooks]',
                type: 'group',
                title: '企业微信',
                button_title: '添加渠道',
                accordion_title_prefix: '企业微信群',
                accordion_title_by: ['name'],
                value: [
                    { id: 'wc_alpha000001', enabled: true, name: '运维群', wecom_webhook_key: '', __has_secret_wecom_webhook_key: true, __masked_wecom_webhook_key: '••••0001' },
                ],
                default: [],
                fields: [
                    { id: 'id', type: 'hidden', default: '', default_id_prefix: 'wc' },
                    { id: 'enabled', type: 'switcher', title: '启用', default: true },
                    { id: 'name', type: 'text', title: '名称', default: '企业微信群' },
                    { id: 'wecom_webhook_key', type: 'textarea', title: 'Webhook Key', class: 'oyiso-secret-field', attributes: { rows: 3 } },
                ],
            },
            {
                key: 'oyiso-setting-tg-group',
                id: 'telegram_channels',
                name: 'oyiso[oyiso_notify_channels][telegram_channels]',
                type: 'group',
                title: 'Telegram',
                button_title: '添加 Telegram 渠道',
                accordion_title_prefix: 'Telegram 群组',
                value: [
                    { id: 'tg_beta0000002', enabled: true, name: 'TG 主群', bot_token: '', chat_ids: '7997698960', __has_secret_bot_token: true, __masked_bot_token: '••••3456' },
                ],
                default: [],
                fields: [
                    { id: 'id', type: 'hidden', default: '', default_id_prefix: 'tg' },
                    { id: 'enabled', type: 'switcher', title: '启用', default: true },
                    { id: 'name', type: 'text', title: '名称', default: 'Telegram 群组' },
                    { id: 'bot_token', type: 'text', title: 'Bot Token', class: 'oyiso-secret-field', attributes: { type: 'password' } },
                    { id: 'chat_ids', type: 'textarea', title: 'Chat ID', default: '' },
                ],
            },
            {
                key: 'oyiso-setting-event-picker',
                id: 'woo_notify_selected_channels',
                name: 'oyiso[woo_notify_selected_channels]',
                type: 'widget',
                widget: 'notify-channel-picker',
                title: '推送渠道',
                value: ['wc_alpha000001'],
                default: ['wc_alpha000001'],
                widget_data: {
                    channels: [
                        { id: 'wc_alpha000001', platform: 'wecom', name: '运维群', enabled: true },
                        { id: 'tg_beta0000002', platform: 'telegram', name: 'TG 主群', enabled: true },
                    ],
                },
            },
        ],
        extraHtml: `
            <div class="oyiso-setting oyiso-setting-tabbed" data-setting-id="oyiso_notify_channels">
                <div class="oyiso-setting-body">
                    <div data-setting-control="oyiso-setting-wc-group"></div>
                    <div data-setting-control="oyiso-setting-tg-group"></div>
                </div>
            </div>
            <div class="oyiso-setting oyiso-setting-widget" data-setting-id="woo_notify_selected_channels">
                <div class="oyiso-setting-title"><span class="oyiso-setting-label">推送渠道</span></div>
                <div class="oyiso-setting-body">
                    <div data-setting-control="oyiso-setting-event-picker"></div>
                </div>
            </div>
        `,
    });
    await settle(60);

    const picker = () => f.document.querySelector('[data-notify-channel-picker="woo_notify_selected_channels"]');
    const openDropdown = async () => {
        const trigger = picker().querySelector('.oyiso-combobox-trigger');
        assert.ok(trigger, 'multi-select combobox trigger should exist');
        trigger.click();
        await settle(50);
    };
    const closeDropdown = async () => {
        const trigger = picker().querySelector('.oyiso-combobox-trigger');
        trigger?.click();
        await settle(40);
    };
    assert.ok(picker(), 'notify channel picker should mount');
    assert.ok(f.document.querySelector('[data-setting-group="wecom_webhooks"] .oyiso-secret-input.is-multiline textarea'), 'WeCom webhook key renders as multiline secret textarea');
    assert.equal(picker().querySelectorAll('.oyiso-combobox-chip').length, 1, 'initial selected channel renders as chip');
    assert.equal(f.document.querySelector('.oyiso-settings-unsaved-trigger'), null, 'initial mount must be clean');

    // 1. Adding a new WeCom channel in top library generates wc_<12hex> id and live-appears in dropdown.
    const addWcBtn = f.document.querySelector('[data-setting-group="wecom_webhooks"] .oyiso-setting-add');
    assert.ok(addWcBtn);
    addWcBtn.click();
    await settle(60);

    const idInputs = [...f.document.querySelectorAll('[data-setting-group="wecom_webhooks"] input[type="hidden"][name$="[id]"]')];
    assert.equal(idInputs.length, 2);
    assert.match(idInputs[1].value, /^wc_[0-9a-f]{12}$/, 'new WeCom channel must auto-generate a wc_<12hex> id');
    const triggers = [...f.document.querySelectorAll('[data-setting-group="wecom_webhooks"] .oyiso-setting-group-trigger')];
    assert.ok(triggers[1].textContent.includes('企业微信群 1'), 'new group item accordion header must include auto-numbered default name');
    const nameInputs = [...f.document.querySelectorAll('[data-setting-group="wecom_webhooks"] input[name$="[name]"]')];
    assert.equal(nameInputs[1].value, '企业微信群 1', 'new group item name input must match auto-numbered default name');

    // Rename newly added channel -> live-updates option label inside dropdown.
    nameInputs[1].value = '财务通知群';
    nameInputs[1].dispatchEvent(new f.window.Event('input', { bubbles: true }));
    await settle(40);

    await openDropdown();
    const dropdownOptions = [...f.document.querySelectorAll('.oyiso-combobox-option')].map(el => el.textContent.trim());
    assert.equal(dropdownOptions.length, 3, 'newly added channel must live-appear in multi-select dropdown');
    assert.ok(dropdownOptions.includes('财务通知群'), 'renaming a channel in top library must live-update dropdown option');
    await closeDropdown();

    // 2. Top-bar 撤回 cleanly reverts both top library and picker back to baseline.
    f.document.querySelector('.oyiso-settings-revert').click();
    await settle(60);
    assert.equal(f.document.querySelectorAll('[data-setting-group="wecom_webhooks"] .oyiso-setting-group-item').length, 1);
    assert.equal(picker().querySelectorAll('.oyiso-combobox-chip').length, 1);
    assert.equal(f.document.querySelector('.oyiso-settings-unsaved-trigger'), null);

    // 3. Selecting Telegram channel from multi-select dropdown shows exact diff and saves only the selected channels delta.
    await openDropdown();
    const tgOption = [...f.document.querySelectorAll('.oyiso-combobox-option')].find(el => el.textContent.includes('TG 主群'));
    assert.ok(tgOption, 'Telegram channel option must appear in dropdown');
    tgOption.click();
    await settle(60);
    assert.equal(picker().querySelectorAll('.oyiso-combobox-chip').length, 2, 'selecting Telegram adds chip');

    const unsavedTrigger = f.document.querySelector('.oyiso-settings-unsaved-trigger');
    assert.ok(unsavedTrigger, 'selecting a channel must mark form dirty');
    unsavedTrigger.click();
    await settle(40);
    assert.equal(f.document.querySelector('.oyiso-unsaved-item-summary')?.textContent, '已选 1 个 → 已选 2 个');

    const savedPayloads = [];
    f.window.fetch = async (_url, init) => {
        const params = new URLSearchParams(String(init?.body || ''));
        if (params.get('action') === 'oyiso_save') {
            savedPayloads.push(JSON.parse(params.get('settings') || '{}'));
        }
        return {
            ok: true,
            status: 200,
            async json() {
                return { success: true, data: { notice: '设置已保存', errors: {} } };
            },
        };
    };

    f.document.querySelector('.oyiso-settings-save').click();
    await settle(80);
    assert.equal(savedPayloads.length, 1);
    assert.deepEqual(savedPayloads[0], { woo_notify_selected_channels: ['wc_alpha000001', 'tg_beta0000002'] });
});
