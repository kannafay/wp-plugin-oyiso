const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { JSDOM } = require('jsdom');

const scriptSource = fs.readFileSync(
    path.resolve(__dirname, '../../src/plugin-extensions/woocommerce-variation-swatches/assets/swatches.js'),
    'utf8'
);

function bootDom(html, overrides = {}) {
    const fetchCalls = [];
    const dom = new JSDOM(`<!doctype html><html><body>${html}</body></html>`, {
        url: 'http://vape.local/shop/',
        runScripts: 'dangerously',
    });

    const { window } = dom;
    window.requestAnimationFrame = cb => { cb(); return 1; };
    window.oyisoVariationSwatches = {
        restUrl: 'http://vape.local/wp-json/oyiso/v1/variation-swatches/product/',
        ajaxUrl: 'http://vape.local/wp-admin/admin-ajax.php',
        ajaxAction: 'oyiso_swatch_add_to_cart',
        nonce: 'test-nonce',
        cartUrl: 'http://vape.local/cart/',
        settings: Object.assign({
            cardMode: 'hybrid',
            cardMaxSwatches: 5,
            cardUpdateImage: true,
            modalShowSku: true,
            singleShowSelected: true,
            oosBehavior: 'cross',
            showTooltip: true,
        }, overrides.settings || {}),
        i18n: {
            selectOptions: 'Select options',
            addToCart: 'Add to cart',
            adding: 'Adding…',
            added: 'Added to cart',
            viewCart: 'View cart',
            outOfStock: 'Out of stock',
            inStock: 'In stock',
            unavailable: 'Unavailable',
            chooseOptions: 'Please select options',
            loading: 'Loading options…',
            close: 'Close',
            more: 'More',
            less: 'Less',
        },
    };

    window.fetch = async (url, opts = {}) => {
        fetchCalls.push({ url: String(url), opts });
        if (overrides.onFetch) {
            return overrides.onFetch(String(url), opts);
        }
        return {
            ok: true,
            json: async () => ({ success: true, data: { cart_hash: 'h1', cart_count: 1, fragments: {} } }),
        };
    };

    window.eval(scriptSource);
    return { dom, window, document: window.document, fetchCalls };
}

test('single product page swatches sync native select, disabled options, and label badge', () => {
    const { document } = bootDom(`
        <form class="variations_form">
            <table class="variations">
                <tr>
                    <th class="label"><label for="pa_flavor">Flavor</label></th>
                    <td class="value">
                        <div class="oyiso-swatch-field" data-oyiso-swatch-field="attribute_pa_flavor">
                            <select id="pa_flavor" name="attribute_pa_flavor" class="oyiso-swatch-native-select">
                                <option value="">Choose an option</option>
                                <option value="mint-ice">Mint Ice</option>
                                <option value="cola-lime" disabled>Cola Lime</option>
                            </select>
                            <div class="oyiso-swatches oyiso-swatches--single" role="radiogroup" data-oyiso-attr="attribute_pa_flavor">
                                <button type="button" class="oyiso-swatch" data-value="mint-ice" data-label="Mint Ice">Mint Ice</button>
                                <button type="button" class="oyiso-swatch" data-value="cola-lime" data-label="Cola Lime">Cola Lime</button>
                            </div>
                        </div>
                    </td>
                </tr>
            </table>
        </form>
    `);

    assert.equal(document.querySelector('table.variations').classList.contains('oyiso-variations-table'), true);
    assert.equal(document.querySelector('.oyiso-swatch-attr-name').textContent, 'Flavor:');

    // Clicking <label for="pa_flavor"> must be prevented so native OS dropdown never pops open
    const labelEv = new document.defaultView.MouseEvent('click', { bubbles: true, cancelable: true });
    document.querySelector('label[for="pa_flavor"]').dispatchEvent(labelEv);
    assert.equal(labelEv.defaultPrevented, true);

    const select = document.getElementById('pa_flavor');
    const mintBtn = document.querySelector('[data-value="mint-ice"]');
    const colaBtn = document.querySelector('[data-value="cola-lime"]');

    assert.equal(colaBtn.disabled, true);
    assert.ok(colaBtn.classList.contains('is-unavailable'));

    let changeEvents = 0;
    select.addEventListener('change', () => { changeEvents++; });

    mintBtn.click();
    assert.equal(select.value, 'mint-ice');
    assert.equal(changeEvents, 1);
    assert.ok(mintBtn.classList.contains('is-selected'));
    assert.equal(document.querySelector('.oyiso-swatch-selected-label').textContent, 'Mint Ice');

    // Clicking selected swatch toggles off
    mintBtn.click();
    assert.equal(select.value, '');
    assert.equal(mintBtn.classList.contains('is-selected'), false);
    assert.equal(document.querySelector('.oyiso-swatch-selected-label').textContent, '');
});

test('hybrid card swaps image on swatch click and preselects value when opening modal + caches REST fetch', async () => {
    const modalProduct = {
        product_id: 1876,
        title: 'Airmez Fox 4in1',
        permalink: 'http://vape.local/product/airmez/',
        price_html: '$38.00',
        sku: 'FOX-01',
        image: 'http://vape.local/default.jpg',
        attributes: [{
            name: 'pa_flavor',
            key: 'attribute_pa_flavor',
            label: 'Flavor',
            style: 'label',
            radius: 10,
            default: '',
            terms: [
                { slug: 'mint-ice', label: 'Mint Ice', image: '', color: '', color_secondary: '' },
                { slug: 'grape-ice', label: 'Grape Ice', image: '', color: '', color_secondary: '' },
            ],
        }],
        variations: [
            { variation_id: 2001, attributes: { attribute_pa_flavor: 'mint-ice' }, price_html: '$38.00', sku: 'FOX-MNT', image: 'http://vape.local/mint.jpg', in_stock: true, is_purchasable: true, availability_html: 'In stock', min_qty: 1, max_qty: 10 },
            { variation_id: 2002, attributes: { attribute_pa_flavor: 'grape-ice' }, price_html: '$39.00', sku: 'FOX-GRP', image: 'http://vape.local/grape.jpg', in_stock: true, is_purchasable: true, availability_html: 'In stock', min_qty: 1, max_qty: 10 },
        ],
    };

    const { document, fetchCalls } = bootDom(`
        <li class="product">
            <img class="wp-post-image" src="http://vape.local/default.jpg" />
            <span class="price">$38.00</span>
            <div class="oyiso-card-swatches oyiso-card-swatches--hybrid" data-oyiso-card-swatches="1876" data-oyiso-mode="hybrid">
                <div class="oyiso-swatches oyiso-swatches--card" data-oyiso-attr="attribute_pa_flavor">
                    <button type="button" class="oyiso-swatch" data-value="grape-ice" data-label="Grape Ice" data-image="http://vape.local/grape.jpg" data-price-html="$39.00">Grape</button>
                    <button type="button" class="oyiso-swatch oyiso-swatch--more" data-oyiso-swatch-trigger="1876" data-oyiso-swatch-mode="modal">+5</button>
                </div>
            </div>
            <a href="http://vape.local/product/airmez/" class="button add_to_cart_button" data-oyiso-swatch-trigger="1876" data-oyiso-swatch-mode="hybrid">Select options</a>
        </li>
    `, {
        settings: { afterAddToCart: 'stay' },
        onFetch: async (url) => {
            if (url.includes('/variation-swatches/product/1876')) {
                return { ok: true, json: async () => modalProduct };
            }
            return { ok: true, json: async () => ({ success: true, data: { cart_hash: 'abc', cart_count: 2, fragments: {} } }) };
        },
    });

    const img = document.querySelector('.wp-post-image');
    const grapeSwatch = document.querySelector('[data-value="grape-ice"]');
    grapeSwatch.click();
    assert.equal(img.getAttribute('src'), 'http://vape.local/grape.jpg');
    assert.equal(document.querySelector('.price').innerHTML, '$39.00');

    // Open modal via CTA button -> preselects grape-ice
    document.querySelector('.add_to_cart_button').click();
    await new Promise(r => setTimeout(r, 10));

    const modal = document.getElementById('oyiso-swatch-modal');
    assert.ok(modal.classList.contains('is-open'));
    assert.equal(modal.querySelector('.oyiso-swatch-modal__group-label').textContent, 'Flavor:');
    assert.equal(fetchCalls.filter(c => c.url.includes('/product/1876')).length, 1);

    const modalGrape = modal.querySelector('[data-oyiso-modal-swatch="attribute_pa_flavor"][data-value="grape-ice"]');
    assert.ok(modalGrape.classList.contains('is-selected'));

    // Increment qty to 2 & direct edit to 5, then submit Add to Cart
    const qtyInput = modal.querySelector('.oyiso-swatch-qty__val');
    modal.querySelector('[data-oyiso-modal-qty="1"]').click();
    assert.equal(qtyInput.value, '2');

    qtyInput.value = '5';
    qtyInput.dispatchEvent(new modal.ownerDocument.defaultView.Event('input', { bubbles: true }));
    assert.equal(qtyInput.value, '5');

    const submitBtn = modal.querySelector('[data-oyiso-modal-submit]');
    assert.ok(submitBtn.querySelector('.oyiso-swatch-btn-icon'));
    submitBtn.click();
    await new Promise(r => setTimeout(r, 10));

    assert.equal(modal.classList.contains('is-open'), false);
    const ajaxCall = fetchCalls.find(c => c.url.includes('admin-ajax.php'));
    assert.ok(ajaxCall);
    assert.equal(ajaxCall.opts.body.get('variation_id'), '2002');
    assert.equal(ajaxCall.opts.body.get('quantity'), '5');
    assert.ok(document.getElementById('oyiso-swatch-toast').classList.contains('is-visible'));

    // Reopen modal -> should reuse cache (no second REST request)
    document.querySelector('.oyiso-swatch--more').click();
    await new Promise(r => setTimeout(r, 10));
    assert.equal(fetchCalls.filter(c => c.url.includes('/product/1876')).length, 1);
});

test('inline card matches variation, switches CTA to Add to cart, expands collapsed items, and adds directly', async () => {
    const variations = [
        { id: 3001, attrs: { attribute_pa_flavor: 'mint-ice' }, price_html: '$24.00', image: 'http://vape.local/mint.jpg', srcset: '', sizes: '', in_stock: true, purchasable: true },
        { id: 3002, attrs: { attribute_pa_flavor: 'peach' }, price_html: '$25.00', image: 'http://vape.local/peach.jpg', srcset: '', sizes: '', in_stock: false, purchasable: true },
    ];

    const { document, fetchCalls } = bootDom(`
        <li class="product">
            <img class="wp-post-image" src="http://vape.local/base.jpg" />
            <span class="price">$24.00 – $25.00</span>
            <div class="oyiso-card-swatches oyiso-card-swatches--inline" data-oyiso-card-swatches="1441" data-oyiso-mode="inline" data-oyiso-variations='${JSON.stringify(variations)}'>
                <div class="oyiso-card-swatches__row" data-oyiso-inline-attr="attribute_pa_flavor">
                    <div class="oyiso-card-swatches__head"><span class="oyiso-card-swatches__label">Flavor</span><span data-oyiso-selected-label></span></div>
                    <div class="oyiso-swatches oyiso-swatches--card-inline" data-oyiso-attr="attribute_pa_flavor">
                        <button type="button" class="oyiso-swatch" data-value="mint-ice" data-label="Mint Ice" data-image="http://vape.local/mint.jpg">Mint</button>
                        <button type="button" class="oyiso-swatch is-collapsed" data-oyiso-collapsed="1" data-value="peach" data-label="Peach">Peach</button>
                        <button type="button" class="oyiso-swatch oyiso-swatch--more" data-oyiso-inline-expand aria-expanded="false">+1</button>
                    </div>
                </div>
            </div>
            <a href="http://vape.local/product/merry/" class="button add_to_cart_button" data-oyiso-swatch-trigger="1441" data-oyiso-swatch-mode="inline">Select options</a>
        </li>
    `, { settings: { cardMode: 'inline' } });

    const cta = document.querySelector('.add_to_cart_button');
    const mintBtn = document.querySelector('[data-value="mint-ice"]');
    const peachBtn = document.querySelector('[data-value="peach"]');
    const expandBtn = document.querySelector('[data-oyiso-inline-expand]');

    assert.equal(peachBtn.disabled, false);
    assert.ok(peachBtn.classList.contains('is-oos'));
    assert.equal(peachBtn.classList.contains('is-unavailable'), false);
    assert.ok(peachBtn.classList.contains('is-collapsed'));
    expandBtn.click();
    assert.equal(peachBtn.classList.contains('is-collapsed'), false);

    // Selecting OOS swatch on inline card previews its image & price while keeping CTA as Select options
    peachBtn.click();
    assert.ok(peachBtn.classList.contains('is-selected'));
    assert.equal(document.querySelector('.wp-post-image').getAttribute('src'), 'http://vape.local/peach.jpg');
    assert.equal(document.querySelector('.price').innerHTML, '$25.00');
    assert.equal(cta.textContent, 'Select options');
    assert.equal(cta.dataset.oyisoReady, '0');

    mintBtn.click();
    assert.equal(cta.textContent, 'Add to cart');
    assert.equal(document.querySelector('[data-oyiso-selected-label]').textContent, 'Mint Ice');

    cta.click();
    await new Promise(r => setTimeout(r, 10));
    assert.equal(fetchCalls.length, 1);
    assert.equal(fetchCalls[0].opts.body.get('variation_id'), '3001');
});

test('floating tooltip attaches to body, clamps within viewport via CSS vars, and glides smoothly', () => {
    const { window, document } = bootDom(`
        <button id="edge-swatch" type="button" class="oyiso-swatch" data-oyiso-tooltip="Arctic Mint Ice">M</button>
    `);

    const btn = document.getElementById('edge-swatch');
    btn.getBoundingClientRect = () => ({ left: 2, top: 60, width: 26, height: 26, right: 28, bottom: 86 });
    const tip = document.getElementById('oyiso-swatch-tooltip') || (() => {
        btn.dispatchEvent(new window.Event('focusin', { bubbles: true }));
        return document.getElementById('oyiso-swatch-tooltip');
    })();

    tip.getBoundingClientRect = () => ({ width: 120, height: 24, left: 0, top: 0, right: 120, bottom: 24 });
    btn.dispatchEvent(new window.Event('focusin', { bubbles: true }));

    assert.equal(tip.parentElement, document.body);
    assert.ok(tip.classList.contains('is-visible'));
    assert.equal(tip.textContent, 'Arctic Mint Ice');
    assert.ok(parseInt(tip.style.getPropertyValue('--oyiso-tip-x'), 10) >= 8);
});

test('switching tooltip target morphs pill width/height and cross-fades outgoing/incoming text', async () => {
    const { window, document } = bootDom(`
        <button id="sw-a" type="button" class="oyiso-swatch" data-oyiso-tooltip="Cola">A</button>
        <button id="sw-b" type="button" class="oyiso-swatch" data-oyiso-tooltip="Strawberry Watermelon Bubblegum">B</button>
    `);

    const a = document.getElementById('sw-a');
    const b = document.getElementById('sw-b');
    a.getBoundingClientRect = () => ({ left: 40, top: 100, width: 34, height: 34, right: 74, bottom: 134 });
    b.getBoundingClientRect = () => ({ left: 100, top: 100, width: 34, height: 34, right: 134, bottom: 134 });

    a.dispatchEvent(new window.Event('pointerover', { bubbles: true }));
    const tip = document.getElementById('oyiso-swatch-tooltip');
    const sizer = document.getElementById('oyiso-swatch-tooltip-sizer');
    sizer.getBoundingClientRect = () => (sizer.textContent === 'Cola'
        ? { width: 48, height: 28, left: 0, top: 0, right: 48, bottom: 28 }
        : { width: 210, height: 46, left: 0, top: 0, right: 210, bottom: 46 });

    a.dispatchEvent(new window.Event('pointerover', { bubbles: true }));
    assert.equal(tip.style.width, '49px');
    assert.equal(tip.style.height, '28px');

    b.dispatchEvent(new window.Event('pointerover', { bubbles: true }));
    assert.equal(tip.style.width, '211px');
    assert.equal(tip.style.height, '46px');
    assert.equal(tip.querySelectorAll('.oyiso-swatch-tooltip__text.is-leaving').length, 1);

    await new Promise(r => setTimeout(r, 170));
    assert.equal(tip.querySelectorAll('.oyiso-swatch-tooltip__text.is-leaving').length, 0);
    assert.equal(tip.textContent, 'Strawberry Watermelon Bubblegum');
});

test('desktop click on hovered swatch keeps tooltip visible until pointer leaves', () => {
    const { window, document } = bootDom(`
        <div class="oyiso-card-swatches oyiso-card-swatches--hybrid" data-oyiso-card-swatches="1263">
            <div class="oyiso-swatches oyiso-swatches--card" data-oyiso-attr="attribute_pa_flavor">
                <button id="sw-cola" type="button" class="oyiso-swatch" data-value="cola" data-label="Cola" data-oyiso-tooltip="Cola">C</button>
            </div>
        </div>
    `);

    const btn = document.getElementById('sw-cola');
    btn.getBoundingClientRect = () => ({ left: 40, top: 80, width: 34, height: 34, right: 74, bottom: 114 });
    btn.matches = sel => sel === ':hover';

    btn.dispatchEvent(new window.Event('pointerover', { bubbles: true }));
    const tip = document.getElementById('oyiso-swatch-tooltip');
    assert.ok(tip && tip.classList.contains('is-visible'));

    btn.click();
    assert.ok(btn.classList.contains('is-selected'));
    assert.ok(tip.classList.contains('is-visible'), 'tooltip must stay visible while still hovered after click');
});

test('afterAddToCart drawer mode triggers theme mini-cart drawer even when hidden WC overlay is in DOM', async () => {
    let drawerClicked = 0;
    const variations = [
        { id: 4001, attrs: { attribute_pa_flavor: 'mint-ice' }, price_html: '$24.00', image: '', srcset: '', sizes: '', in_stock: true, purchasable: true },
    ];
    const { document } = bootDom(`
        <div class="wc-block-components-drawer__screen-overlay wc-block-components-drawer__screen-overlay--with-slide-out wc-block-components-drawer__screen-overlay--is-hidden"></div>
        <button type="button" class="wc-block-mini-cart__button">Mini Cart</button>
        <li class="product">
            <div class="oyiso-card-swatches oyiso-card-swatches--inline" data-oyiso-card-swatches="1441" data-oyiso-mode="inline" data-oyiso-variations='${JSON.stringify(variations)}'>
                <div class="oyiso-card-swatches__row" data-oyiso-inline-attr="attribute_pa_flavor">
                    <div class="oyiso-swatches oyiso-swatches--card-inline" data-oyiso-attr="attribute_pa_flavor">
                        <button type="button" class="oyiso-swatch" data-value="mint-ice" data-label="Mint Ice">Mint</button>
                    </div>
                </div>
            </div>
            <a href="#" class="button add_to_cart_button" data-oyiso-swatch-trigger="1441" data-oyiso-swatch-mode="inline">Select options</a>
        </li>
    `, { settings: { cardMode: 'inline', afterAddToCart: 'drawer' } });

    document.querySelector('.wc-block-mini-cart__button').addEventListener('click', () => { drawerClicked++; });
    document.querySelector('[data-value="mint-ice"]').click();
    document.querySelector('.add_to_cart_button').click();
    await new Promise(r => setTimeout(r, 160));

    assert.equal(drawerClicked, 1);
});

test('single-attribute card swatch switches Select options CTA to Add to cart and adds directly via AJAX', async () => {
    const { document, fetchCalls } = bootDom(`
        <li class="product">
            <img class="wp-post-image" src="http://vape.local/base.jpg" />
            <span class="price">89,00 zł</span>
            <div class="oyiso-card-swatches oyiso-card-swatches--hybrid" data-oyiso-card-swatches="1269" data-oyiso-mode="hybrid" data-oyiso-single-attr="1">
                <div class="oyiso-swatches oyiso-swatches--card" data-oyiso-attr="attribute_pa_flavor">
                    <button type="button" class="oyiso-swatch" data-value="dr-blue" data-label="Dr Blue" data-variation-id="5001" data-image="http://vape.local/blue.jpg">Blue</button>
                    <button type="button" class="oyiso-swatch is-oos" data-value="sold-out" data-label="Sold Out">Out</button>
                    <button type="button" class="oyiso-swatch oyiso-swatch--more" data-oyiso-swatch-trigger="1269" data-oyiso-swatch-mode="modal">+5</button>
                </div>
            </div>
            <a href="http://vape.local/product/airmez/" class="wp-block-button__link add_to_cart_button" data-oyiso-swatch-trigger="1269" data-oyiso-swatch-mode="hybrid"><span>Select options</span></a>
        </li>
    `);

    const cta = document.querySelector('.add_to_cart_button');
    const moreBtn = document.querySelector('.oyiso-swatch--more');
    const blueBtn = document.querySelector('[data-value="dr-blue"]');
    const oosBtn = document.querySelector('[data-value="sold-out"]');

    // Click in-stock swatch -> bottom CTA switches to Add to cart while +5 stays untouched
    blueBtn.click();
    assert.equal(cta.textContent.trim(), 'Add to cart');
    assert.equal(moreBtn.textContent.trim(), '+5');

    // Clicking bottom CTA adds variation 5001 directly without opening modal
    cta.click();
    await new Promise(r => setTimeout(r, 10));
    assert.equal(fetchCalls.length, 1);
    assert.equal(fetchCalls[0].opts.body.get('variation_id'), '5001');
    assert.equal(cta.textContent.trim(), 'Add to cart');

    // Clicking OOS swatch reverts CTA back to Select options
    oosBtn.click();
    assert.equal(cta.textContent.trim(), 'Select options');

    // Clicking in-stock swatch again then deselecting reverts CTA to Select options
    blueBtn.click();
    assert.equal(cta.textContent.trim(), 'Add to cart');
    blueBtn.click();
    assert.equal(cta.textContent.trim(), 'Select options');
});

test('opening modal directly without card preselect does not auto-select first variation', async () => {
    const modalProduct = {
        product_id: 1269,
        title: 'Airmez Lux 60000 Puffs',
        permalink: 'http://vape.local/product/airmez-lux/',
        price_html: '89,00 zł',
        sku: 'AIRMEZ-LUX',
        image: 'http://vape.local/default.jpg',
        attributes: [{
            name: 'pa_flavor',
            key: 'attribute_pa_flavor',
            label: 'Flavor',
            style: 'auto_image',
            radius: 6,
            default: '',
            terms: [
                { slug: 'bingo-crush', label: 'Bingo Crush', image: 'http://vape.local/1.jpg', color: '', color_secondary: '' },
                { slug: 'cherry-cola', label: 'Cherry Cola', image: 'http://vape.local/2.jpg', color: '', color_secondary: '' },
            ],
        }],
        variations: [
            { variation_id: 6001, attributes: { attribute_pa_flavor: 'bingo-crush' }, price_html: '89,00 zł', sku: 'BC', image: 'http://vape.local/1.jpg', in_stock: true, is_purchasable: true, availability_html: 'In stock', min_qty: 1, max_qty: 10 },
            { variation_id: 6002, attributes: { attribute_pa_flavor: 'cherry-cola' }, price_html: '89,00 zł', sku: 'CC', image: 'http://vape.local/2.jpg', in_stock: true, is_purchasable: true, availability_html: 'In stock', min_qty: 1, max_qty: 10 },
        ],
    };

    const { document } = bootDom(`
        <li class="product">
            <a href="#" class="button add_to_cart_button" data-oyiso-swatch-trigger="1269" data-oyiso-swatch-mode="modal">Select options</a>
        </li>
    `, {
        onFetch: async () => ({ ok: true, json: async () => modalProduct }),
    });

    document.querySelector('.add_to_cart_button').click();
    await new Promise(r => setTimeout(r, 10));

    const modal = document.getElementById('oyiso-swatch-modal');
    assert.equal(modal.querySelectorAll('.oyiso-swatch.is-selected').length, 0);
    assert.equal(modal.querySelector('[data-oyiso-modal-submit]').disabled, true);
});

test('preloaded JSON opens modal instantly with zero REST requests and lazy-creates swatch images on open', () => {
    const preloaded = {
        '1269': {
            product_id: 1269,
            title: 'Airmez Lux',
            permalink: 'http://vape.local/product/airmez-lux/',
            price_html: '89,00 zł',
            sku: 'AIRMEZ',
            image: 'http://vape.local/thumb.jpg',
            attributes: [{
                name: 'pa_flavor',
                key: 'attribute_pa_flavor',
                label: 'Flavor',
                style: 'auto_image',
                radius: 6,
                default: '',
                terms: [
                    { slug: 'dr-blue', label: 'Dr Blue', image: 'http://vape.local/dr-blue-150x150.jpg', color: '', color_secondary: '' },
                ],
            }],
            variations: [
                { variation_id: 7001, attributes: { attribute_pa_flavor: 'dr-blue' }, price_html: '89,00 zł', sku: 'DB', image: 'http://vape.local/dr-blue-300x300.jpg', in_stock: true, is_purchasable: true, availability_html: 'In stock', min_qty: 1, max_qty: 10 },
            ],
        },
    };

    const { document, fetchCalls } = bootDom(`
        <li class="product">
            <a href="#" class="button add_to_cart_button" data-oyiso-swatch-trigger="1269" data-oyiso-swatch-mode="modal">Select options</a>
        </li>
        <script type="application/json" id="oyiso-swatch-preload">${JSON.stringify(preloaded)}</script>
    `);

    // Before clicking, zero modal <img> tags exist in DOM
    assert.equal(document.querySelectorAll('#oyiso-swatch-modal img').length, 0);

    document.querySelector('.add_to_cart_button').click();
    assert.equal(fetchCalls.length, 0, 'preloaded product must not trigger REST fetch');
    const modal = document.getElementById('oyiso-swatch-modal');
    assert.equal(modal.querySelector('.oyiso-swatch-modal__loading'), null);
    assert.ok(modal.querySelector('img[src="http://vape.local/dr-blue-150x150.jpg"]'));
});

function loadModalStyles(document) {
    for (const asset of [
        'admin/assets/overlayscrollbars.min.css',
        'plugin-extensions/woocommerce-variation-swatches/assets/swatches.css',
    ]) {
        const style = document.createElement('style');
        style.textContent = fs.readFileSync(path.resolve(__dirname, '../../src', asset), 'utf8');
        document.head.append(style);
    }
}

test('open dialog sheds its transform and only clips the scrollbar viewport while its contents fit', t => {
    const { window, document } = bootDom(`
        <div class="oyiso-swatch-modal is-open"><div class="oyiso-swatch-modal__dialog">
            <div class="oyiso-swatch-modal__body" data-overlayscrollbars="host">
                <div data-overlayscrollbars-viewport="overflowXHidden overflowYHidden"></div>
            </div>
        </div></div>`);
    t.after(() => window.close());
    loadModalStyles(document);
    const dialog = window.getComputedStyle(document.querySelector('.oyiso-swatch-modal__dialog'));
    assert.equal(dialog.transform, 'none');
    assert.equal(dialog.willChange, 'auto');

    const viewport = document.querySelector('[data-overlayscrollbars-viewport]');
    assert.equal(window.getComputedStyle(viewport.parentElement).overflow, 'clip');
    assert.equal(window.getComputedStyle(viewport).overflow, 'clip');
    viewport.setAttribute('data-overlayscrollbars-viewport', 'overflowXHidden overflowYScroll');
    assert.notEqual(window.getComputedStyle(viewport).overflow, 'clip');
});

test('native modal body restores scrolling when its contents outgrow the viewport', t => {
    const { window, document } = bootDom(`
        <button data-oyiso-swatch-trigger="1" data-oyiso-swatch-mode="modal">Select options</button>
        <script type="application/json" id="oyiso-swatch-preload">{"1":{"product_id":1,"title":"Test"}}</script>`);
    t.after(() => window.close());
    loadModalStyles(document);
    let onResize;
    const observed = new Set();
    window.ResizeObserver = class {
        constructor(callback) { onResize = callback; }
        observe(el) { observed.add(el); }
        disconnect() { observed.clear(); }
    };
    document.querySelector('[data-oyiso-swatch-trigger]').click();
    const body = document.querySelector('.oyiso-swatch-modal__body');
    const inner = body.querySelector('.oyiso-swatch-modal__body-inner');
    assert.ok(observed.has(body) && observed.has(inner));
    assert.equal(body.hasAttribute('data-overlayscrollbars-initialize'), false);

    let contentHeight = 80;
    Object.defineProperty(body, 'clientHeight', { value: 100 });
    Object.defineProperty(inner, 'offsetHeight', { get: () => contentHeight });
    onResize();
    assert.equal(window.getComputedStyle(body).overflow, 'clip');
    contentHeight = 120;
    onResize();
    assert.notEqual(window.getComputedStyle(body).overflow, 'clip');
    assert.equal(window.getComputedStyle(body).overflowY, 'auto');
    contentHeight = 100;
    onResize();
    assert.equal(window.getComputedStyle(body).overflow, 'clip');
});

test('non-destructive card button text swap preserves WoodMart icon & wrapper DOM intact', () => {
    const { document } = bootDom(`
        <li class="product">
            <div class="oyiso-card-swatches oyiso-card-swatches--hybrid" data-oyiso-card-swatches="1269" data-oyiso-mode="hybrid" data-oyiso-single-attr="1">
                <div class="oyiso-swatches oyiso-swatches--card" data-oyiso-attr="attribute_pa_flavor">
                    <button type="button" class="oyiso-swatch" data-value="cherry" data-label="Cherry" data-variation-id="8001">C</button>
                </div>
            </div>
            <a href="#" class="button product_type_variable add_to_cart_button add-to-cart-loop" data-oyiso-swatch-trigger="1269" data-oyiso-swatch-mode="hybrid"><span class="wd-action-icon"><span class="wd-check-icon"></span></span><span class="wd-action-text" aria-hidden="true">Select options</span></a>
        </li>
    `);

    const btn = document.querySelector('.add_to_cart_button');
    const swatch = document.querySelector('[data-value="cherry"]');

    swatch.click();
    assert.ok(btn.querySelector('.wd-action-icon .wd-check-icon'), 'WoodMart icon markup must stay untouched');
    assert.equal(btn.querySelector('.wd-action-text').textContent, 'Add to cart');

    swatch.click();
    assert.ok(btn.querySelector('.wd-action-icon .wd-check-icon'));
    assert.equal(btn.querySelector('.wd-action-text').textContent, 'Select options');
});

test('mobile bottom-sheet handle supports real drag-down to dismiss and snap-back', () => {
    const preloaded = {
        '1263': {
            product_id: 1263,
            title: 'Hifancy Dream',
            permalink: 'http://vape.local/product/hifancy/',
            price_html: '99,90 zł',
            sku: 'HF-45K',
            image: '',
            attributes: [],
            variations: [],
        },
    };
    const { window, document } = bootDom(`
        <li class="product">
            <a href="#" class="button add_to_cart_button" data-oyiso-swatch-trigger="1263" data-oyiso-swatch-mode="modal">Select options</a>
        </li>
        <script type="application/json" id="oyiso-swatch-preload">${JSON.stringify(preloaded)}</script>
    `);

    window.matchMedia = q => ({ matches: q.includes('max-width: 639px') });
    document.querySelector('.add_to_cart_button').click();

    const modal = document.getElementById('oyiso-swatch-modal');
    const handle = modal.querySelector('.oyiso-swatch-modal__handle');
    assert.ok(modal.classList.contains('is-open'));

    const firePointer = (target, type, clientY) => {
        const ev = new window.Event(type, { bubbles: true, cancelable: true });
        ev.clientY = clientY;
        ev.pointerId = 1;
        ev.pointerType = 'touch';
        target.dispatchEvent(ev);
    };

    // Small drag (20px) snaps back without closing
    firePointer(handle, 'pointerdown', 200);
    firePointer(document, 'pointermove', 220);
    firePointer(document, 'pointerup', 220);
    assert.ok(modal.classList.contains('is-open'), 'small drag should snap back');

    // Drag down past threshold (140px) dismisses modal
    firePointer(handle, 'pointerdown', 200);
    firePointer(document, 'pointermove', 340);
    firePointer(document, 'pointerup', 340);
    assert.equal(modal.classList.contains('is-open'), false, 'drag past threshold should close sheet');
});

test('single product form submit intercepts cleanly via AJAX and obeys afterAddToCart setting', async () => {
    const { window, document, fetchCalls } = bootDom(`
        <form class="variations_form" data-product_id="1269">
            <div class="oyiso-swatch-field">
                <select name="attribute_pa_flavor">
                    <option value="dr-blue" selected>Dr Blue</option>
                </select>
                <div class="oyiso-swatches oyiso-swatches--single"></div>
            </div>
            <input type="hidden" name="product_id" value="1269" />
            <input type="hidden" name="variation_id" value="1338" />
            <input type="number" name="quantity" value="2" />
            <button type="submit" class="single_add_to_cart_button button">Add to cart</button>
        </form>
    `, { settings: { afterAddToCart: 'stay' } });

    const form = document.querySelector('form.variations_form');
    const submitEv = new window.Event('submit', { bubbles: true, cancelable: true });
    form.dispatchEvent(submitEv);
    assert.equal(submitEv.defaultPrevented, true);

    await new Promise(r => setTimeout(r, 10));
    assert.equal(fetchCalls.length, 1);
    assert.equal(fetchCalls[0].opts.body.get('product_id'), '1269');
    assert.equal(fetchCalls[0].opts.body.get('variation_id'), '1338');
    assert.equal(fetchCalls[0].opts.body.get('quantity'), '2');
    assert.ok(document.getElementById('oyiso-swatch-toast').classList.contains('is-visible'));
    assert.equal(document.querySelector('.single_add_to_cart_button').textContent, 'Add to cart');
});

test('clicking View cart in bottom toast opens theme side-cart drawer when present instead of navigating', async () => {
    let drawerOpened = 0;
    const { window, document } = bootDom(`
        <div class="wd-header-cart cart-widget-opener"><a href="http://vape.local/cart">Cart</a></div>
        <form class="variations_form" data-product_id="1269">
            <div class="oyiso-swatch-field">
                <select name="attribute_pa_flavor"><option value="dr-blue" selected>Dr Blue</option></select>
                <div class="oyiso-swatches oyiso-swatches--single"></div>
            </div>
            <input type="hidden" name="product_id" value="1269" />
            <input type="hidden" name="variation_id" value="1338" />
            <button type="submit" class="single_add_to_cart_button button">Add to cart</button>
        </form>
    `, { settings: { afterAddToCart: 'stay' } });

    document.querySelector('.cart-widget-opener > a').addEventListener('click', e => {
        e.preventDefault();
        drawerOpened++;
    });

    document.querySelector('form.variations_form').dispatchEvent(new window.Event('submit', { bubbles: true, cancelable: true }));
    await new Promise(r => setTimeout(r, 10));

    const viewCartLink = document.querySelector('[data-oyiso-toast-cart]');
    assert.ok(viewCartLink);
    const clickEv = new window.MouseEvent('click', { bubbles: true, cancelable: true });
    viewCartLink.dispatchEvent(clickEv);

    assert.equal(clickEv.defaultPrevented, true);
    assert.equal(drawerOpened, 1);
    assert.equal(document.getElementById('oyiso-swatch-toast').classList.contains('is-visible'), false);
});

test('bottom add-to-cart toast renders a close button that dismisses the toast on click', async () => {
    const { window, document } = bootDom(`
        <form class="variations_form" data-product_id="1269">
            <div class="oyiso-swatch-field">
                <select name="attribute_pa_flavor"><option value="dr-blue" selected>Dr Blue</option></select>
                <div class="oyiso-swatches oyiso-swatches--single"></div>
            </div>
            <input type="hidden" name="product_id" value="1269" />
            <input type="hidden" name="variation_id" value="1338" />
            <button type="submit" class="single_add_to_cart_button button">Add to cart</button>
        </form>
    `, { settings: { afterAddToCart: 'stay' } });

    document.querySelector('form.variations_form').dispatchEvent(new window.Event('submit', { bubbles: true, cancelable: true }));
    await new Promise(r => setTimeout(r, 10));

    const toast = document.getElementById('oyiso-swatch-toast');
    const closeBtn = toast.querySelector('[data-oyiso-toast-close]');
    assert.ok(toast.classList.contains('is-visible'));
    assert.ok(closeBtn, 'toast close button should render');
    assert.equal(closeBtn.getAttribute('aria-label'), 'Close');

    const clickEv = new window.MouseEvent('click', { bubbles: true, cancelable: true });
    closeBtn.dispatchEvent(clickEv);

    assert.equal(clickEv.defaultPrevented, true);
    assert.equal(toast.classList.contains('is-visible'), false);
});

test('mobile bottom-sheet body supports smooth touch drag-down at top without pointercancel interruption', () => {
    const preloaded = {
        '1263': {
            product_id: 1263,
            title: 'Hifancy Dream',
            permalink: 'http://vape.local/product/hifancy/',
            price_html: '99,90 zł',
            sku: 'HF-45K',
            image: '',
            attributes: [
                {
                    key: 'attribute_pa_flavor',
                    label: 'Flavor',
                    style: 'label',
                    terms: [{ slug: 'cola', name: 'Cola' }],
                },
            ],
            variations: [],
        },
    };
    const { window, document } = bootDom(`
        <li class="product">
            <a href="#" class="button add_to_cart_button" data-oyiso-swatch-trigger="1263" data-oyiso-swatch-mode="modal">Select options</a>
        </li>
        <script type="application/json" id="oyiso-swatch-preload">${JSON.stringify(preloaded)}</script>
    `);

    window.matchMedia = query => ({ matches: query.includes('max-width: 639px') });

    document.querySelector('[data-oyiso-swatch-trigger]').click();
    const modal = document.getElementById('oyiso-swatch-modal');
    const dialog = modal.querySelector('.oyiso-swatch-modal__dialog');
    const body = modal.querySelector('.oyiso-swatch-modal__body');
    const swatch = body.querySelector('[data-oyiso-modal-swatch]');
    assert.ok(modal.classList.contains('is-open'));
    assert.ok(swatch);

    const makeTouch = (type, clientX, clientY) => {
        const ev = new window.Event(type, { bubbles: true, cancelable: true });
        const point = { identifier: 7, clientX, clientY };
        ev.touches = type === 'touchend' ? [] : [point];
        ev.changedTouches = [point];
        return ev;
    };

    // Start touch drag on swatch inside body while scrollTop === 0
    swatch.dispatchEvent(makeTouch('touchstart', 120, 300));
    const move1 = makeTouch('touchmove', 120, 306);
    document.dispatchEvent(move1);
    assert.equal(move1.defaultPrevented, true, 'downward body touchmove at scrollTop 0 must preventDefault');
    assert.equal(dialog.classList.contains('is-dragging'), true);

    // Stray pointercancel from browser must NOT abort active touch drag
    document.dispatchEvent(new window.Event('pointercancel', { bubbles: true }));
    assert.equal(dialog.classList.contains('is-dragging'), true, 'pointercancel must not abort body touch drag');

    // Pull down past threshold and release -> closes modal cleanly
    document.dispatchEvent(makeTouch('touchmove', 120, 440));
    document.dispatchEvent(makeTouch('touchend', 120, 440));
    assert.equal(modal.classList.contains('is-open'), false, 'body touch drag past threshold should dismiss sheet');
});

test('card direct add-to-cart never adds .added class or passes card button to WC added_to_cart so Blocksy-style auto-hide themes keep CTA visible', async () => {
    const addedEvents = [];
    const { window, document, fetchCalls } = bootDom(`
        <div data-products="type-1">
            <li class="product">
                <div class="oyiso-card-swatches oyiso-card-swatches--hybrid" data-oyiso-card-swatches="1876" data-oyiso-mode="hybrid" data-oyiso-single-attr="1">
                    <div class="oyiso-swatches oyiso-swatches--card" data-oyiso-attr="attribute_pa_flavor">
                        <button type="button" class="oyiso-swatch" data-value="mango" data-label="Mango" data-variation-id="9001">M</button>
                        <button type="button" class="oyiso-swatch" data-value="cherry" data-label="Cherry" data-variation-id="9002">C</button>
                    </div>
                </div>
                <div class="ct-woo-card-actions" data-add-to-cart="auto-hide">
                    <a href="http://vape.local/product/airmez/" class="button add_to_cart_button" data-oyiso-swatch-trigger="1876" data-oyiso-swatch-mode="hybrid">Select options</a>
                </div>
            </li>
        </div>
    `, {
        settings: { cardMode: 'hybrid', afterAddToCart: 'stay' },
        ajaxHandler: async () => ({
            ok: true,
            json: async () => ({ success: true, data: { fragments: {}, cart_hash: 'abc' } }),
        }),
    });

    // 1. Stay mode: select variation, click Add to cart -> button stays visible without `.added`
    const cta = document.querySelector('[data-oyiso-swatch-trigger="1876"]');
    document.querySelector('[data-value="mango"]').click();
    assert.equal(cta.textContent.trim(), 'Add to cart');
    cta.click();
    await new Promise(r => setTimeout(r, 20));
    assert.equal(fetchCalls.length, 1);
    assert.equal(cta.classList.contains('added'), false, 'card CTA must not receive .added class (auto-hide themes set .added { display: none })');
    assert.equal(cta.classList.contains('loading'), false);

    // Selecting another swatch and adding again continues to work smoothly
    document.querySelector('[data-value="cherry"]').click();
    cta.click();
    await new Promise(r => setTimeout(r, 20));
    assert.equal(fetchCalls.length, 2);
    assert.equal(cta.classList.contains('added'), false);

    // 2. Drawer mode: jQuery added_to_cart must pass an empty jQuery object so WC updateButton never hides or replaces the card CTA
    const drawerEnv = bootDom(`
        <div data-products="type-1">
            <li class="product">
                <div class="oyiso-card-swatches oyiso-card-swatches--hybrid" data-oyiso-card-swatches="1876" data-oyiso-mode="hybrid" data-oyiso-single-attr="1">
                    <div class="oyiso-swatches oyiso-swatches--card" data-oyiso-attr="attribute_pa_flavor">
                        <button type="button" class="oyiso-swatch" data-value="mango" data-label="Mango" data-variation-id="9001">M</button>
                    </div>
                </div>
                <div class="ct-woo-card-actions" data-add-to-cart="auto-hide">
                    <a href="http://vape.local/product/airmez/" class="button add_to_cart_button" data-oyiso-swatch-trigger="1876" data-oyiso-swatch-mode="hybrid">Select options</a>
                </div>
            </li>
        </div>
    `, {
        settings: { cardMode: 'hybrid', afterAddToCart: 'drawer' },
        ajaxHandler: async () => ({
            ok: true,
            json: async () => ({ success: true, data: { fragments: { '.cart': '<div class="cart">1</div>' }, cart_hash: 'xyz' } }),
        }),
    });
    drawerEnv.window.jQuery = el => ({
        length: el ? 1 : 0,
        0: el || undefined,
        trigger(name, args) {
            if (name === 'added_to_cart') addedEvents.push(args);
        },
    });
    const drawerCta = drawerEnv.document.querySelector('[data-oyiso-swatch-trigger="1876"]');
    drawerEnv.document.querySelector('[data-value="mango"]').click();
    drawerCta.click();
    await new Promise(r => setTimeout(r, 20));
    assert.equal(addedEvents.length, 1);
    assert.equal(addedEvents[0][2].length, 0, 'drawer added_to_cart must pass empty jQuery collection instead of card button');
    assert.equal(drawerCta.classList.contains('added'), false);
});

test('stale REST fetch for earlier product does not overwrite newly opened modal', async () => {
    let resolveSlowA;
    const slowPromiseA = new Promise(resolve => { resolveSlowA = resolve; });
    const productA = {
        product_id: 101,
        title: 'Slow Product A',
        permalink: 'http://vape.local/product/a/',
        price_html: '$10.00',
        sku: 'SKU-A',
        image: '',
        attributes: [],
        variations: [],
    };
    const productB = {
        product_id: 102,
        title: 'Fast Product B',
        permalink: 'http://vape.local/product/b/',
        price_html: '$20.00',
        sku: 'SKU-B',
        image: '',
        attributes: [],
        variations: [],
    };

    const { document } = bootDom(`
        <li class="product"><a href="#" data-oyiso-swatch-trigger="101" data-oyiso-swatch-mode="modal">Open A</a></li>
        <li class="product"><a href="#" data-oyiso-swatch-trigger="102" data-oyiso-swatch-mode="modal">Open B</a></li>
    `, {
        onFetch: async url => {
            if (url.includes('/product/101')) {
                await slowPromiseA;
                return { ok: true, json: async () => productA };
            }
            return { ok: true, json: async () => productB };
        },
    });

    // Open A (slow), close it, then open B (fast)
    document.querySelector('[data-oyiso-swatch-trigger="101"]').click();
    document.querySelector('[data-oyiso-modal-close]').click();
    document.querySelector('[data-oyiso-swatch-trigger="102"]').click();
    await new Promise(r => setTimeout(r, 15));

    const modal = document.getElementById('oyiso-swatch-modal');
    assert.equal(modal.querySelector('#oyiso-swatch-modal-title').textContent, 'Fast Product B');

    // Now resolve A's late response -> must NOT overwrite Product B
    resolveSlowA();
    await new Promise(r => setTimeout(r, 15));
    assert.equal(modal.querySelector('#oyiso-swatch-modal-title').textContent, 'Fast Product B');
});

test('card cover swap clears and restores <picture><source srcset> and clears stale hybrid price', () => {
    const { document } = bootDom(`
        <li class="product">
            <picture>
                <source srcset="http://vape.local/base.webp 1x" type="image/webp" />
                <img class="wp-post-image" src="http://vape.local/base.jpg" srcset="http://vape.local/base-300.jpg 300w" sizes="300px" />
            </picture>
            <span class="price">$10.00 – $20.00</span>
            <div class="oyiso-card-swatches oyiso-card-swatches--hybrid" data-oyiso-card-swatches="501" data-oyiso-mode="hybrid" data-oyiso-single-attr="1">
                <div class="oyiso-swatches oyiso-swatches--card" data-oyiso-attr="attribute_pa_flavor">
                    <button type="button" class="oyiso-swatch" data-value="priced" data-label="Priced" data-variation-id="601" data-image="http://vape.local/v1.jpg" data-price-html="$15.00">P</button>
                    <button type="button" class="oyiso-swatch" data-value="unpriced" data-label="Unpriced" data-variation-id="602" data-image="http://vape.local/v2.jpg">U</button>
                </div>
            </div>
        </li>
    `);

    const source = document.querySelector('picture source');
    const img = document.querySelector('.wp-post-image');
    const price = document.querySelector('.price');
    const pricedBtn = document.querySelector('[data-value="priced"]');
    const unpricedBtn = document.querySelector('[data-value="unpriced"]');

    pricedBtn.click();
    assert.equal(img.getAttribute('src'), 'http://vape.local/v1.jpg');
    assert.equal(source.hasAttribute('srcset'), false, '<source srcset> must be cleared while showing variation image');
    assert.equal(price.innerHTML, '$15.00');

    // Switching to variation without data-price-html must restore base price instead of keeping stale $15.00
    unpricedBtn.click();
    assert.equal(img.getAttribute('src'), 'http://vape.local/v2.jpg');
    assert.equal(price.innerHTML, '$10.00 – $20.00');

    // Deselecting restores original <img> and <source srcset>
    unpricedBtn.click();
    assert.equal(img.getAttribute('src'), 'http://vape.local/base.jpg');
    assert.equal(source.getAttribute('srcset'), 'http://vape.local/base.webp 1x');
});

test('modal swatch tooltip updates with Out of stock status when combination becomes unavailable', () => {
    const preloaded = {
        '777': {
            product_id: 777,
            title: 'Two-Attr Product',
            permalink: 'http://vape.local/product/two/',
            price_html: '$30.00',
            sku: 'TWO',
            image: '',
            attributes: [
                {
                    name: 'pa_color',
                    key: 'attribute_pa_color',
                    label: 'Color',
                    style: 'color',
                    radius: 8,
                    default: '',
                    terms: [
                        { slug: 'red', label: 'Red', image: '', color: '#ef4444', color_secondary: '' },
                        { slug: 'blue', label: 'Blue', image: '', color: '#3b82f6', color_secondary: '' },
                    ],
                },
                {
                    name: 'pa_size',
                    key: 'attribute_pa_size',
                    label: 'Size',
                    style: 'label',
                    radius: 8,
                    default: '',
                    terms: [
                        { slug: 's', label: 'Small', image: '', color: '', color_secondary: '' },
                        { slug: 'l', label: 'Large', image: '', color: '', color_secondary: '' },
                    ],
                },
            ],
            variations: [
                { variation_id: 701, attributes: { attribute_pa_color: 'red', attribute_pa_size: 's' }, price_html: '$30.00', sku: 'R-S', image: '', in_stock: true, is_purchasable: true, availability_html: 'In stock', min_qty: 1, max_qty: 10 },
                { variation_id: 702, attributes: { attribute_pa_color: 'blue', attribute_pa_size: 's' }, price_html: '$30.00', sku: 'B-S', image: '', in_stock: true, is_purchasable: true, availability_html: 'In stock', min_qty: 1, max_qty: 10 },
                { variation_id: 703, attributes: { attribute_pa_color: 'blue', attribute_pa_size: 'l' }, price_html: '$32.00', sku: 'B-L', image: '', in_stock: true, is_purchasable: true, availability_html: 'In stock', min_qty: 1, max_qty: 10 },
                { variation_id: 704, attributes: { attribute_pa_color: 'red', attribute_pa_size: 'l' }, price_html: '$32.00', sku: 'R-L', image: '', in_stock: false, is_purchasable: true, availability_html: 'Out of stock', min_qty: 1, max_qty: 10 },
            ],
        },
    };

    const { document } = bootDom(`
        <a href="#" data-oyiso-swatch-trigger="777" data-oyiso-swatch-mode="modal">Select</a>
        <script type="application/json" id="oyiso-swatch-preload">${JSON.stringify(preloaded)}</script>
    `);

    document.querySelector('[data-oyiso-swatch-trigger="777"]').click();
    const modal = document.getElementById('oyiso-swatch-modal');
    const redBtn = modal.querySelector('[data-oyiso-modal-swatch="attribute_pa_color"][data-value="red"]');
    const largeBtn = modal.querySelector('[data-oyiso-modal-swatch="attribute_pa_size"][data-value="l"]');

    assert.equal(redBtn.getAttribute('data-oyiso-tooltip'), 'Red');

    largeBtn.click();
    assert.equal(redBtn.disabled, false);
    assert.ok(redBtn.classList.contains('is-oos'));
    assert.equal(redBtn.classList.contains('is-unavailable'), false);
    assert.equal(redBtn.getAttribute('data-oyiso-tooltip'), 'Red (Out of stock)');

    // Clicking OOS combination Red + L previews it while keeping submit disabled as Out of stock
    redBtn.click();
    assert.ok(redBtn.classList.contains('is-selected'));
    assert.ok(largeBtn.classList.contains('is-selected'));
    assert.equal(modal.querySelector('[data-oyiso-modal-sku]').textContent, 'SKU: R-L');
    assert.equal(modal.querySelector('[data-oyiso-modal-stock]').textContent, 'Out of stock');
    assert.ok(modal.querySelector('[data-oyiso-modal-stock]').classList.contains('is-oos'));
    assert.equal(modal.querySelector('[data-oyiso-modal-submit]').disabled, true);
    assert.equal(modal.querySelector('[data-oyiso-modal-submit]').textContent, 'Out of stock');

    // Deselecting L restores Red back to available state
    largeBtn.click();
    assert.equal(redBtn.disabled, false);
    assert.equal(redBtn.classList.contains('is-oos'), false);
    assert.equal(redBtn.getAttribute('data-oyiso-tooltip'), 'Red');
});

test('non-element event targets (document / text node) and invalid fragment selectors do not throw', async () => {
    const { window, document } = bootDom(`
        <li class="product">
            <div class="oyiso-card-swatches oyiso-card-swatches--hybrid" data-oyiso-card-swatches="999" data-oyiso-mode="hybrid" data-oyiso-single-attr="1">
                <div class="oyiso-swatches oyiso-swatches--card" data-oyiso-attr="attribute_pa_flavor">
                    <button type="button" class="oyiso-swatch" data-value="mint" data-label="Mint" data-variation-id="909">M</button>
                </div>
            </div>
            <a href="#" class="button add_to_cart_button" data-oyiso-swatch-trigger="999" data-oyiso-swatch-mode="hybrid">Select options</a>
        </li>
    `, {
        settings: { afterAddToCart: 'stay' },
        onFetch: async () => ({
            ok: true,
            json: async () => ({
                success: true,
                data: {
                    cart_hash: 'h-invalid-frag',
                    fragments: {
                        'div.widget_shopping_cart_content:first': '<div>broken-jquery-selector</div>',
                    },
                },
            }),
        }),
    });

    // Dispatching events directly on document (no .closest method) must not throw
    assert.doesNotThrow(() => {
        document.dispatchEvent(new window.Event('click', { bubbles: true }));
        document.dispatchEvent(new window.Event('pointerdown', { bubbles: true }));
        document.dispatchEvent(new window.Event('pointerover', { bubbles: true }));
        document.dispatchEvent(new window.Event('pointerout', { bubbles: true }));
        document.dispatchEvent(new window.Event('focusin', { bubbles: true }));
        document.dispatchEvent(new window.Event('focusout', { bubbles: true }));
        document.dispatchEvent(new window.Event('input', { bubbles: true }));
        document.dispatchEvent(new window.Event('blur', { bubbles: true }));
    });

    // Invalid CSS fragment selector from a third-party plugin must not break add-to-cart completion
    document.querySelector('[data-value="mint"]').click();
    document.querySelector('.add_to_cart_button').click();
    await new Promise(r => setTimeout(r, 15));

    const toast = document.getElementById('oyiso-swatch-toast');
    assert.ok(toast && toast.classList.contains('is-visible'));
    assert.ok(toast.textContent.includes('Added to cart'));
});

test('dynamically injected single product form initializes on wc_variation_form event', () => {
    const { window, document } = bootDom('<div id="quick-view-host"></div>');

    document.getElementById('quick-view-host').innerHTML = `
        <form class="variations_form">
            <table class="variations">
                <tr>
                    <th class="label"><label for="pa_color">Color</label></th>
                    <td class="value">
                        <div class="oyiso-swatch-field" data-oyiso-swatch-field="attribute_pa_color">
                            <select id="pa_color" name="attribute_pa_color">
                                <option value="">Choose</option>
                                <option value="black">Black</option>
                            </select>
                            <div class="oyiso-swatches oyiso-swatches--single" data-oyiso-attr="attribute_pa_color">
                                <button type="button" class="oyiso-swatch" data-value="black" data-label="Black">Black</button>
                            </div>
                        </div>
                    </td>
                </tr>
            </table>
        </form>
    `;

    document.dispatchEvent(new window.CustomEvent('wc_variation_form', { bubbles: true }));

    const form = document.querySelector('form.variations_form');
    assert.equal(form.dataset.oyisoSwatchesBound, '1');
    assert.equal(document.querySelector('table.variations').classList.contains('oyiso-variations-table'), true);

    document.querySelector('[data-value="black"]').click();
    assert.equal(document.getElementById('pa_color').value, 'black');
    assert.equal(document.querySelector('.oyiso-swatch-selected-label').textContent, 'Black');
});

test('inline +N expand chip toggles collapsed swatches, aria-label and tooltip text', () => {
    const { document } = bootDom(`
        <div id="oyiso-swatch-tooltip" class="oyiso-swatch-tooltip" role="tooltip" aria-hidden="true"></div>
        <div class="oyiso-swatches oyiso-swatches--card-inline">
            <button type="button" class="oyiso-swatch" data-value="a">A</button>
            <button type="button" class="oyiso-swatch is-collapsed" data-value="b" data-oyiso-collapsed="1">B</button>
            <button type="button" class="oyiso-swatch oyiso-swatch--more" data-oyiso-inline-expand aria-expanded="false" aria-label="More" data-oyiso-tooltip="More">+1</button>
        </div>
    `);

    const btn = document.querySelector('.oyiso-swatch--more');
    const hidden = document.querySelector('[data-value="b"]');

    btn.click();
    assert.equal(btn.getAttribute('aria-expanded'), 'true');
    assert.equal(btn.textContent, 'Less');
    assert.equal(btn.getAttribute('aria-label'), 'Less');
    assert.equal(btn.getAttribute('data-oyiso-tooltip'), 'Less');
    assert.equal(hidden.classList.contains('is-collapsed'), false);

    btn.click();
    assert.equal(btn.getAttribute('aria-expanded'), 'false');
    assert.equal(btn.textContent, '+1');
    assert.equal(btn.getAttribute('aria-label'), 'More');
    assert.equal(btn.getAttribute('data-oyiso-tooltip'), 'More');
    assert.equal(hidden.classList.contains('is-collapsed'), true);
});

test('swatches CSS aligns z-index above WP admin bar/AI assistant, unifies 3px focus rings, and protects active press states', () => {
    const css = fs.readFileSync(
        path.resolve(__dirname, '../../src/plugin-extensions/woocommerce-variation-swatches/assets/swatches.css'),
        'utf8'
    );
    assert.match(css, /\.oyiso-swatch-modal\s*\{[\s\S]*?z-index:\s*170010;/);
    assert.match(css, /\.oyiso-swatch-toast\s*\{[\s\S]*?z-index:\s*170015;[\s\S]*?visibility:\s*hidden;/);
    assert.match(css, /\.oyiso-swatch-tooltip\s*\{[\s\S]*?z-index:\s*170020;/);
    assert.doesNotMatch(css, /\.oyiso-swatch:focus-visible\s*\{[^}]*outline:\s*2px\s+solid/);
    assert.doesNotMatch(css, /\.oyiso-swatch-toast__close:focus-visible\s*\{[^}]*outline:\s*2px\s+solid/);
    assert.match(css, /\.oyiso-swatch-modal__close:focus-visible\s*\{/);
    assert.match(css, /\.oyiso-swatch-qty__btn:focus-visible\s*\{/);
    assert.match(css, /\.oyiso-swatch-modal__submit:focus-visible\s*\{/);
    assert.match(css, /\.oyiso-swatch-modal__close:active\s*\{[^}]*transform:\s*scale\(0\.92\)\s*!important;/);
    assert.match(css, /\.oyiso-swatch-spinner\s*\{\s*animation:\s*none\s*!important;/);
});

test('hybrid card image swap never overwrites a swatch thumbnail and OOS preselect does not lock modal attributes', async () => {
    const preloaded = {
        777: {
            product_id: 777,
            title: 'Test Pod',
            permalink: 'http://vape.local/product/test-pod/',
            image: '',
            thumb: '',
            price_html: '$10',
            attributes: [
                {
                    name: 'pa_flavor',
                    key: 'attribute_pa_flavor',
                    label: 'Flavor',
                    style: 'label',
                    terms: [
                        { slug: 'mint', label: 'Mint' },
                        { slug: 'cola', label: 'Cola' },
                    ],
                },
                {
                    name: 'pa_nic',
                    key: 'attribute_pa_nic',
                    label: 'Nicotine',
                    style: 'label',
                    terms: [{ slug: '2', label: '2%' }],
                },
            ],
            variations: [
                { variation_id: 7771, attributes: { attribute_pa_flavor: 'mint', attribute_pa_nic: '2' }, in_stock: false, is_purchasable: false, price_html: '$10' },
                { variation_id: 7772, attributes: { attribute_pa_flavor: 'cola', attribute_pa_nic: '2' }, in_stock: true, is_purchasable: true, price_html: '$10' },
            ],
        },
    };
    const { window, document } = bootDom(`
        <script type="application/json" id="oyiso-swatch-preload">${JSON.stringify(preloaded)}</script>
        <li class="product">
            <div class="oyiso-card-swatches oyiso-card-swatches--hybrid" data-oyiso-card-swatches="777" data-oyiso-attr-count="2">
                <div class="oyiso-swatches oyiso-swatches--card" data-oyiso-attr="attribute_pa_flavor">
                    <button type="button" class="oyiso-swatch oyiso-swatch--auto-image is-oos" data-value="mint" data-image="http://vape.local/mint.jpg"><span class="oyiso-swatch__media"><img src="http://vape.local/thumb-mint.jpg" /></span></button>
                    <button type="button" class="oyiso-swatch oyiso-swatch--more" data-oyiso-swatch-trigger="777" data-oyiso-swatch-mode="hybrid" data-oyiso-tooltip="More">+1</button>
                </div>
            </div>
        </li>
    `);

    const swatchBtn = document.querySelector('.oyiso-swatch[data-value="mint"]');
    const thumbImg = swatchBtn.querySelector('img');
    swatchBtn.click();
    assert.equal(thumbImg.getAttribute('src'), 'http://vape.local/thumb-mint.jpg', 'must not overwrite swatch thumbnail when card lacks product image');

    const moreBtn = document.querySelector('.oyiso-swatch--more');
    moreBtn.click();
    await new Promise(r => setTimeout(r, 30));

    const modal = document.getElementById('oyiso-swatch-modal');
    assert.ok(modal.classList.contains('is-open'));
    assert.ok(modal.querySelector('.oyiso-swatch-modal__title a .oyiso-swatch-modal__title-arrow svg'), 'modal title link must display an inline product-link arrow indicator');
    assert.equal(modal.querySelector('.oyiso-swatch-modal__title a').textContent, 'Test Pod');
    const modalMint = modal.querySelector('[data-oyiso-modal-swatch="attribute_pa_flavor"][data-value="mint"]');
    assert.equal(modalMint.classList.contains('is-selected'), true, 'OOS preselect carries into modal for preview');
    assert.equal(modalMint.classList.contains('is-oos'), true, 'OOS preselect stays marked is-oos');
    assert.equal(modal.querySelector('[data-oyiso-modal-swatch="attribute_pa_nic"][data-value="2"]').disabled, false, 'sibling attribute stays selectable');

    // Closing modal restores focus to opener without popping a stray tooltip
    document.dispatchEvent(new window.KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    assert.equal(modal.classList.contains('is-open'), false);
    assert.equal(modal.getAttribute('aria-hidden'), 'true');
    assert.equal(document.activeElement, moreBtn);
    const tip = document.getElementById('oyiso-swatch-tooltip');
    assert.equal(Boolean(tip && tip.classList.contains('is-visible')), false, 'closing modal must not trigger opener tooltip');

    // Opening and closing synchronously before rAF must not zombie-reopen the modal
    moreBtn.click();
    document.dispatchEvent(new window.KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    await new Promise(r => setTimeout(r, 40));
    assert.equal(modal.classList.contains('is-open'), false, 'stale rAF must not reopen closed modal');
});

test('auto-row card swatches fit 1 row, adapt to card resize, hide +N when all fit, and support 2 rows', async () => {
    const makeSwatchHtml = count => Array.from({ length: count }, (_, idx) => (
        `<button type="button" class="oyiso-swatch oyiso-swatch--auto-image" data-value="v${idx + 1}" data-label="V${idx + 1}"><span class="oyiso-swatch__media"></span></button>`
    )).join('');

    const html = `
        <div class="oyiso-card-swatches oyiso-card-swatches--hybrid" id="card-1row" data-oyiso-card-swatches="101" data-oyiso-mode="hybrid" data-oyiso-auto-rows="1" data-oyiso-total-terms="14">
            <div class="oyiso-swatches oyiso-swatches--card" style="padding:4px;column-gap:6px;">
                ${makeSwatchHtml(14)}
                <button type="button" class="oyiso-swatch oyiso-swatch--more is-auto-hidden" data-oyiso-auto-more="1" data-oyiso-swatch-trigger="101" data-oyiso-swatch-mode="modal">+0</button>
            </div>
        </div>
        <div class="oyiso-card-swatches oyiso-card-swatches--hybrid" id="card-2row" data-oyiso-card-swatches="102" data-oyiso-mode="hybrid" data-oyiso-auto-rows="2" data-oyiso-total-terms="14">
            <div class="oyiso-swatches oyiso-swatches--card" style="padding:4px;column-gap:6px;">
                ${makeSwatchHtml(14)}
                <button type="button" class="oyiso-swatch oyiso-swatch--more is-auto-hidden" data-oyiso-auto-more="1" data-oyiso-swatch-trigger="102" data-oyiso-swatch-mode="modal">+0</button>
            </div>
        </div>
    `;

    const dom = new JSDOM(`<!doctype html><html><body>${html}</body></html>`, {
        url: 'http://vape.local/shop/',
        runScripts: 'dangerously',
    });
    const { window } = dom;
    const { document } = window;
    window.requestAnimationFrame = cb => { cb(); return 1; };

    let resizeCallback = null;
    window.ResizeObserver = class {
        constructor(cb) { resizeCallback = cb; }
        observe() {}
        unobserve() {}
        disconnect() {}
    };

    const widths = { 'card-1row': 260, 'card-2row': 260 };
    ['card-1row', 'card-2row'].forEach(id => {
        const host = document.getElementById(id);
        host.getBoundingClientRect = () => ({ width: widths[id], height: 42, top: 0, left: 0, right: widths[id], bottom: 42 });
        host.querySelectorAll('.oyiso-swatch[data-value]').forEach(btn => {
            btn.getBoundingClientRect = () => ({ width: 34, height: 34, top: 0, left: 0, right: 34, bottom: 34 });
        });
        const more = host.querySelector('[data-oyiso-auto-more]');
        more.getBoundingClientRect = () => {
            const digits = String(more.textContent || '').replace(/\D/g, '').length || 1;
            const w = digits >= 2 ? 36 : 32;
            return { width: w, height: 30, top: 0, left: 0, right: w, bottom: 30 };
        };
    });

    window.oyisoVariationSwatches = {
        restUrl: 'http://vape.local/wp-json/oyiso/v1/variation-swatches/product/',
        ajaxUrl: 'http://vape.local/wp-admin/admin-ajax.php',
        ajaxAction: 'oyiso_swatch_add_to_cart',
        nonce: 'n',
        cartUrl: 'http://vape.local/cart/',
        settings: { cardMode: 'hybrid', cardLimitMode: 'auto', cardMaxRows: 1, cardMaxSwatches: 5, showTooltip: false },
        i18n: { more: 'More', less: 'Less' },
    };

    window.eval(scriptSource);

    const visibleCount = id => document.querySelectorAll(`#${id} .oyiso-swatch[data-value]:not(.is-auto-hidden)`).length;
    const moreEl = id => document.querySelector(`#${id} [data-oyiso-auto-more]`);

    // 260px - 8px padding - 1px = 251px inner: 5*34 + 4*6 = 194, +6 +32 = 232 <= 251 (6 would need 234+6+32=272)
    assert.equal(visibleCount('card-1row'), 5);
    assert.equal(moreEl('card-1row').classList.contains('is-auto-hidden'), false);
    assert.equal(moreEl('card-1row').textContent, '+9');
    assert.equal(document.getElementById('card-1row').dataset.oyisoAutoReady, '1');

    // 2 rows on 260px: row1 fits 6 (234px), row2 fits 5 + "+3" (232px) => 11 visible + "+3"
    assert.equal(visibleCount('card-2row'), 11);
    assert.equal(moreEl('card-2row').classList.contains('is-auto-hidden'), false);
    assert.equal(moreEl('card-2row').textContent, '+3');

    // Resize card-1row wider to 340px (inner 331px): 7*34 + 6*6 = 274, +6 +34 = 314 <= 331 => 7 visible + "+7"
    let swatchMeasuresDuringResize = 0;
    document.querySelectorAll('#card-1row .oyiso-swatch[data-value]').forEach(btn => {
        const orig = btn.getBoundingClientRect;
        btn.getBoundingClientRect = () => {
            swatchMeasuresDuringResize++;
            return orig.call(btn);
        };
    });
    widths['card-1row'] = 340;
    resizeCallback([{ target: document.getElementById('card-1row') }]);
    assert.equal(visibleCount('card-1row'), 7);
    assert.equal(moreEl('card-1row').textContent, '+7');
    assert.equal(swatchMeasuresDuringResize, 0, 'resize must reuse cached swatch widths without unhiding/re-measuring');

    // Resize card-1row wide enough for all 14 (14*34 + 13*6 = 554px -> 580px container): all visible, +N hidden
    widths['card-1row'] = 580;
    resizeCallback([{ target: document.getElementById('card-1row') }]);
    assert.equal(visibleCount('card-1row'), 14);
    assert.equal(moreEl('card-1row').classList.contains('is-auto-hidden'), true);

    const css = fs.readFileSync(
        path.resolve(__dirname, '../../src/plugin-extensions/woocommerce-variation-swatches/assets/swatches.css'),
        'utf8'
    );
    assert.match(css, /\.oyiso-swatches--card \.oyiso-swatch--more[\s\S]*?height:\s*var\(--oyiso-card-swatch-size\)\s*!important;/);
    assert.match(css, /\[data-oyiso-auto-rows\]:not\(\[data-oyiso-auto-ready="1"\]\)[\s\S]*?max-height:\s*var\(--oyiso-auto-max-h,[\s\S]*?opacity:\s*0;/);
    assert.doesNotMatch(css, /\[data-oyiso-auto-rows\]:not\(\[data-oyiso-auto-ready="1"\]\)[^\{]*\{[^}]*max-height:\s*calc\(/, 'auto-row pre-ready max-height must avoid calc() so CSS minifiers like WP Rocket cannot strip + spaces');

    dom.window.close();
});

test('auto-row handles variable-width label pills, capped totalTerms, and inline expand/collapse', () => {
    const html = `
        <div class="oyiso-card-swatches oyiso-card-swatches--hybrid" id="card-pills" data-oyiso-card-swatches="201" data-oyiso-mode="hybrid" data-oyiso-auto-rows="1" data-oyiso-total-terms="30">
            <div class="oyiso-swatches oyiso-swatches--card" style="padding:4px;column-gap:6px;">
                <button type="button" class="oyiso-swatch oyiso-swatch--label" data-value="a" data-label="Mint">Mint</button>
                <button type="button" class="oyiso-swatch oyiso-swatch--label" data-value="b" data-label="Strawberry Ice">Strawberry Ice</button>
                <button type="button" class="oyiso-swatch oyiso-swatch--label" data-value="c" data-label="Cola">Cola</button>
                <button type="button" class="oyiso-swatch oyiso-swatch--label" data-value="d" data-label="Watermelon">Watermelon</button>
                <button type="button" class="oyiso-swatch oyiso-swatch--more is-auto-hidden" data-oyiso-auto-more="1" data-oyiso-swatch-trigger="201" data-oyiso-swatch-mode="modal">+26</button>
            </div>
        </div>
        <div class="oyiso-card-swatches oyiso-card-swatches--inline" data-oyiso-card-swatches="202" data-oyiso-mode="inline" data-oyiso-variations="[]">
            <div class="oyiso-card-swatches__row" id="inline-row" data-oyiso-inline-attr="attribute_pa_flavor" data-oyiso-auto-rows="1" data-oyiso-total-terms="5">
                <div class="oyiso-swatches oyiso-swatches--card-inline" style="padding:4px;column-gap:6px;">
                    <button type="button" class="oyiso-swatch oyiso-swatch--auto-image" data-value="f1">1</button>
                    <button type="button" class="oyiso-swatch oyiso-swatch--auto-image" data-value="f2">2</button>
                    <button type="button" class="oyiso-swatch oyiso-swatch--auto-image" data-value="f3">3</button>
                    <button type="button" class="oyiso-swatch oyiso-swatch--auto-image" data-value="f4">4</button>
                    <button type="button" class="oyiso-swatch oyiso-swatch--auto-image" data-value="f5">5</button>
                    <button type="button" class="oyiso-swatch oyiso-swatch--more is-auto-hidden" data-oyiso-inline-expand data-oyiso-auto-more="1" aria-expanded="false">+0</button>
                </div>
            </div>
        </div>
    `;

    const dom = new JSDOM(`<!doctype html><html><body>${html}</body></html>`, {
        url: 'http://vape.local/shop/',
        runScripts: 'dangerously',
    });
    const { window } = dom;
    const { document } = window;
    window.requestAnimationFrame = cb => { cb(); return 1; };

    const pillsHost = document.getElementById('card-pills');
    // 220 - 8 - 1 = 211px inner
    pillsHost.getBoundingClientRect = () => ({ width: 220, height: 42, top: 0, left: 0, right: 220, bottom: 42 });
    const pillWidths = [56, 100, 52, 92];
    pillsHost.querySelectorAll('.oyiso-swatch[data-value]').forEach((btn, idx) => {
        btn.getBoundingClientRect = () => ({ width: pillWidths[idx], height: 34, top: 0, left: 0, right: pillWidths[idx], bottom: 34 });
    });
    const pillsMore = pillsHost.querySelector('[data-oyiso-auto-more]');
    pillsMore.getBoundingClientRect = () => ({ width: 38, height: 30, top: 0, left: 0, right: 38, bottom: 30 });

    const inlineRow = document.getElementById('inline-row');
    // 158 - 8 = 150px inner: 2*34 + 6 = 74, +6 +32 = 112 <= 150; 3*34 + 12 = 114, +6 +32 = 152 > 150 -> 2 visible + "+3"
    inlineRow.getBoundingClientRect = () => ({ width: 158, height: 42, top: 0, left: 0, right: 158, bottom: 42 });
    inlineRow.querySelectorAll('.oyiso-swatch[data-value]').forEach(btn => {
        btn.getBoundingClientRect = () => ({ width: 34, height: 34, top: 0, left: 0, right: 34, bottom: 34 });
    });
    const inlineMore = inlineRow.querySelector('[data-oyiso-auto-more]');
    inlineMore.getBoundingClientRect = () => ({ width: 32, height: 30, top: 0, left: 0, right: 32, bottom: 30 });

    window.oyisoVariationSwatches = {
        restUrl: 'http://vape.local/wp-json/oyiso/v1/variation-swatches/product/',
        ajaxUrl: 'http://vape.local/wp-admin/admin-ajax.php',
        ajaxAction: 'oyiso_swatch_add_to_cart',
        nonce: 'n',
        cartUrl: 'http://vape.local/cart/',
        settings: { cardMode: 'hybrid', cardLimitMode: 'auto', cardMaxRows: 1, cardMaxSwatches: 5, showTooltip: false },
        i18n: { more: 'More', less: 'Less' },
    };

    window.eval(scriptSource);

    // Variable widths: 56 + 6 + 100 = 162, +6 +38 = 206 <= 211 (adding 52 would be 220 > 211) -> 2 visible, overflow = 30 - 2 = +28
    assert.equal(pillsHost.querySelectorAll('.oyiso-swatch[data-value]:not(.is-auto-hidden)').length, 2);
    assert.equal(pillsMore.textContent, '+28');

    // Inline row: 2 visible, 3 collapsed, "+3" shown
    assert.equal(inlineRow.querySelectorAll('.oyiso-swatch[data-value]:not(.is-collapsed)').length, 2);
    assert.equal(inlineMore.textContent, '+3');

    // Clicking inline expand reveals all 5 swatches
    inlineMore.click();
    assert.equal(inlineRow.querySelectorAll('.oyiso-swatch[data-value]:not(.is-collapsed)').length, 5);
    assert.equal(inlineMore.getAttribute('aria-expanded'), 'true');

    // Clicking again collapses back cleanly
    inlineMore.click();
    assert.equal(inlineRow.querySelectorAll('.oyiso-swatch[data-value]:not(.is-collapsed)').length, 2);
    assert.equal(inlineMore.textContent, '+3');

    dom.window.close();
});

test('auto-row deselects a selected swatch and restores card image, price, and CTA when resize hides it', () => {
    const swatchesHtml = Array.from({ length: 10 }, (_, idx) => (
        `<button type="button" class="oyiso-swatch oyiso-swatch--auto-image" data-value="v${idx + 1}" data-label="V${idx + 1}" data-variation-id="${500 + idx}" data-image="http://vape.local/v${idx + 1}.jpg" data-price-html="$${10 + idx}"><span class="oyiso-swatch__media"><img src="http://vape.local/t${idx + 1}.jpg" /></span></button>`
    )).join('');

    const html = `
        <li class="product">
            <img class="attachment-woocommerce_thumbnail" src="http://vape.local/default.jpg" />
            <span class="price">$9</span>
            <div class="oyiso-card-swatches oyiso-card-swatches--hybrid" id="card-deselect" data-oyiso-card-swatches="501" data-oyiso-mode="hybrid" data-oyiso-single-attr="1" data-oyiso-auto-rows="1" data-oyiso-total-terms="10">
                <div class="oyiso-swatches oyiso-swatches--card" data-oyiso-attr="attribute_pa_flavor" style="padding:4px;column-gap:6px;">
                    ${swatchesHtml}
                    <button type="button" class="oyiso-swatch oyiso-swatch--more is-auto-hidden" data-oyiso-auto-more="1" data-oyiso-swatch-trigger="501" data-oyiso-swatch-mode="modal">+0</button>
                </div>
            </div>
            <a href="#" class="button" data-oyiso-swatch-trigger="501" data-oyiso-swatch-mode="hybrid">Select options</a>
        </li>
    `;

    const dom = new JSDOM(`<!doctype html><html><body>${html}</body></html>`, {
        url: 'http://vape.local/shop/',
        runScripts: 'dangerously',
    });
    const { window } = dom;
    const { document } = window;
    window.requestAnimationFrame = cb => { cb(); return 1; };

    let resizeCallback = null;
    window.ResizeObserver = class {
        constructor(cb) { resizeCallback = cb; }
        observe() {}
        unobserve() {}
        disconnect() {}
    };

    let cardWidth = 340;
    const host = document.getElementById('card-deselect');
    host.getBoundingClientRect = () => ({ width: cardWidth, height: 42, top: 0, left: 0, right: cardWidth, bottom: 42 });
    host.querySelectorAll('.oyiso-swatch[data-value]').forEach(btn => {
        btn.getBoundingClientRect = () => ({ width: 34, height: 34, top: 0, left: 0, right: 34, bottom: 34 });
    });
    const moreBtn = host.querySelector('[data-oyiso-auto-more]');
    moreBtn.getBoundingClientRect = () => ({ width: 34, height: 34, top: 0, left: 0, right: 34, bottom: 34 });

    window.oyisoVariationSwatches = {
        restUrl: 'http://vape.local/wp-json/oyiso/v1/variation-swatches/product/',
        ajaxUrl: 'http://vape.local/wp-admin/admin-ajax.php',
        ajaxAction: 'oyiso_swatch_add_to_cart',
        nonce: 'n',
        cartUrl: 'http://vape.local/cart/',
        settings: { cardMode: 'hybrid', cardLimitMode: 'auto', cardMaxRows: 1, cardUpdateImage: true, showTooltip: false },
        i18n: { addToCart: 'Add to cart', selectOptions: 'Select options' },
    };

    window.eval(scriptSource);

    const img = document.querySelector('img.attachment-woocommerce_thumbnail');
    const price = document.querySelector('.price');
    const cta = document.querySelector('a.button');
    const seventh = host.querySelector('[data-value="v7"]');
    const second = host.querySelector('[data-value="v2"]');

    // At 340px, 7 swatches fit -> select v7
    assert.equal(seventh.classList.contains('is-auto-hidden'), false);
    seventh.click();
    assert.equal(seventh.classList.contains('is-selected'), true);
    assert.equal(img.getAttribute('src'), 'http://vape.local/v7.jpg');
    assert.equal(price.innerHTML, '$16');
    assert.equal(cta.textContent, 'Add to cart');
    assert.equal(cta.dataset.oyisoReady, '1');

    // Narrow to 260px -> only 5 swatches fit, so v7 hides and must automatically deselect
    cardWidth = 260;
    resizeCallback([{ target: host }]);
    assert.equal(seventh.classList.contains('is-auto-hidden'), true);
    assert.equal(seventh.classList.contains('is-selected'), false);
    assert.equal(seventh.getAttribute('aria-checked'), 'false');
    assert.equal(host.dataset.oyisoPreselectVal, undefined);
    assert.equal(host.dataset.oyisoReadyVariationId, undefined);
    assert.equal(img.getAttribute('src'), 'http://vape.local/default.jpg');
    assert.equal(price.innerHTML, '$9');
    assert.equal(cta.textContent, 'Select options');
    assert.equal(cta.dataset.oyisoReady, '0');

    // Selecting v2 (which stays visible when narrowed further to 200px) must keep selection intact
    second.click();
    assert.equal(second.classList.contains('is-selected'), true);
    cardWidth = 200;
    resizeCallback([{ target: host }]);
    assert.equal(second.classList.contains('is-auto-hidden'), false);
    assert.equal(second.classList.contains('is-selected'), true);
    assert.equal(cta.dataset.oyisoReady, '1');

    dom.window.close();
});

test('auto-row exact-fit and fractional DPI widths fill row 2 completely with zero empty trailing slots', () => {
    const makeSwatches = n => Array.from({ length: n }, (_, i) => (
        `<button type="button" class="oyiso-swatch oyiso-swatch--auto-image" data-value="v${i + 1}"><span class="oyiso-swatch__media"></span></button>`
    )).join('');

    const html = `
        <div class="oyiso-card-swatches oyiso-card-swatches--hybrid" id="card-20" data-oyiso-card-swatches="9234" data-oyiso-mode="hybrid" data-oyiso-auto-rows="2" data-oyiso-total-terms="20">
            <div class="oyiso-swatches oyiso-swatches--card" style="padding:4px;column-gap:6px;">
                ${makeSwatches(20)}
                <button type="button" class="oyiso-swatch oyiso-swatch--more is-auto-hidden" data-oyiso-auto-more="1" data-oyiso-swatch-trigger="9234" data-oyiso-swatch-mode="modal">+0</button>
            </div>
        </div>
        <div class="oyiso-card-swatches oyiso-card-swatches--hybrid" id="card-14" data-oyiso-card-swatches="9218" data-oyiso-mode="hybrid" data-oyiso-auto-rows="2" data-oyiso-total-terms="14">
            <div class="oyiso-swatches oyiso-swatches--card" style="padding:4px;column-gap:6px;">
                ${makeSwatches(14)}
                <button type="button" class="oyiso-swatch oyiso-swatch--more is-auto-hidden" data-oyiso-auto-more="1" data-oyiso-swatch-trigger="9218" data-oyiso-swatch-mode="modal">+0</button>
            </div>
        </div>
        <div class="oyiso-card-swatches oyiso-card-swatches--hybrid" id="card-dpi" data-oyiso-card-swatches="9200" data-oyiso-mode="hybrid" data-oyiso-auto-rows="2" data-oyiso-total-terms="20">
            <div class="oyiso-swatches oyiso-swatches--card" style="padding:4px;column-gap:6px;">
                ${makeSwatches(20)}
                <button type="button" class="oyiso-swatch oyiso-swatch--more is-auto-hidden" data-oyiso-auto-more="1" data-oyiso-swatch-trigger="9200" data-oyiso-swatch-mode="modal">+0</button>
            </div>
        </div>
    `;

    const dom = new JSDOM(`<!doctype html><html><body>${html}</body></html>`, {
        url: 'http://vape.local/shop/',
        runScripts: 'dangerously',
    });
    const { window } = dom;
    const { document } = window;
    window.requestAnimationFrame = cb => { cb(); return 1; };

    // Exact 268px card (innerWidth = 260px = 7*32 + 6*6) — previously dropped to 6/row (11 visible + 2 empty slots)
    ['card-20', 'card-14'].forEach(id => {
        const host = document.getElementById(id);
        host.getBoundingClientRect = () => ({ width: 268, height: 78, top: 0, left: 0, right: 268, bottom: 78 });
        host.querySelectorAll('.oyiso-swatch[data-value]').forEach(btn => {
            btn.getBoundingClientRect = () => ({ width: 32, height: 32, top: 0, left: 0, right: 32, bottom: 32 });
        });
        host.querySelector('[data-oyiso-auto-more]').getBoundingClientRect = () => ({ width: 32, height: 32, top: 0, left: 0, right: 32, bottom: 32 });
    });

    // Fractional Windows 125% DPI width (195.96px host, 32.01px swatch) — must NOT ceil 32.01 -> 33px
    const dpiHost = document.getElementById('card-dpi');
    dpiHost.getBoundingClientRect = () => ({ width: 195.96, height: 78, top: 0, left: 0, right: 195.96, bottom: 78 });
    dpiHost.querySelectorAll('.oyiso-swatch[data-value]').forEach(btn => {
        btn.getBoundingClientRect = () => ({ width: 32.01, height: 32, top: 0, left: 0, right: 32.01, bottom: 32 });
    });
    dpiHost.querySelector('[data-oyiso-auto-more]').getBoundingClientRect = () => ({ width: 32.01, height: 32, top: 0, left: 0, right: 32.01, bottom: 32 });

    window.oyisoVariationSwatches = {
        restUrl: 'http://vape.local/wp-json/oyiso/v1/variation-swatches/product/',
        ajaxUrl: 'http://vape.local/wp-admin/admin-ajax.php',
        ajaxAction: 'oyiso_swatch_add_to_cart',
        nonce: 'n',
        cartUrl: 'http://vape.local/cart/',
        settings: { cardMode: 'hybrid', cardLimitMode: 'auto', cardMaxRows: 2, showTooltip: false },
        i18n: { more: 'More', less: 'Less' },
    };

    window.eval(scriptSource);

    const visible = id => document.querySelectorAll(`#${id} .oyiso-swatch[data-value]:not(.is-auto-hidden)`).length;
    const more = id => document.querySelector(`#${id} [data-oyiso-auto-more]`);

    // 268px exact: 7 on row 1 + 6 on row 2 + "+7" = 13 visible swatches, 0 empty slots
    assert.equal(visible('card-20'), 13);
    assert.equal(more('card-20').textContent, '+7');
    assert.equal(more('card-20').classList.contains('is-auto-hidden'), false);

    // 268px exact with 14 terms: 7 + 7 = all 14 fit with +N hidden, 0 empty slots
    assert.equal(visible('card-14'), 14);
    assert.equal(more('card-14').classList.contains('is-auto-hidden'), true);

    // 195.96px fractional DPI with 32.01px tiles: 5 on row 1 + 4 on row 2 + "+11" = 9 visible, 0 empty slots
    assert.equal(visible('card-dpi'), 9);
    assert.equal(more('card-dpi').textContent, '+11');

    dom.window.close();
});

test('large-page performance: batched auto-row layout avoids per-card thrashing, defers preload parse, and keeps zero idle non-passive touch listeners', () => {
    const cardCount = 24;
    const swatchesPerCard = 16;
    const cardsHtml = Array.from({ length: cardCount }, (_, c) => {
        const pid = 1000 + c;
        const btns = Array.from({ length: swatchesPerCard }, (_, s) => (
            `<button type="button" class="oyiso-swatch oyiso-swatch--auto-image" data-value="s${s}"><span class="oyiso-swatch__media"></span></button>`
        )).join('');
        return `<div class="oyiso-card-swatches oyiso-card-swatches--hybrid" id="perf-card-${c}" data-oyiso-card-swatches="${pid}" data-oyiso-mode="hybrid" data-oyiso-auto-rows="2" data-oyiso-total-terms="${swatchesPerCard}">
            <div class="oyiso-swatches oyiso-swatches--card" style="padding:4px;column-gap:6px;">
                ${btns}
                <button type="button" class="oyiso-swatch oyiso-swatch--more is-auto-hidden" data-oyiso-auto-more="1" data-oyiso-swatch-trigger="${pid}" data-oyiso-swatch-mode="modal">+0</button>
            </div>
        </div>`;
    }).join('');

    const preload = { '1000': { product_id: 1000, title: 'Lazy Hydrated', permalink: 'http://vape.local/p/1000/', price_html: '$10', attributes: [], variations: [] } };
    const dom = new JSDOM(`<!doctype html><html><body>${cardsHtml}<script type="application/json" id="oyiso-swatch-preload">${JSON.stringify(preload)}</script></body></html>`, {
        url: 'http://vape.local/shop/',
        runScripts: 'dangerously',
    });
    const { window } = dom;
    const { document } = window;
    window.requestAnimationFrame = cb => { cb(); return 1; };

    // Track non-passive touchmove/pointermove listeners on document
    const activeNonPassiveMoves = new Set();
    const origDocAdd = document.addEventListener.bind(document);
    const origDocRemove = document.removeEventListener.bind(document);
    document.addEventListener = (type, fn, opts) => {
        if ((type === 'touchmove' || type === 'pointermove') && opts && opts.passive === false) {
            activeNonPassiveMoves.add(`${type}:${fn.name || 'anon'}`);
        }
        return origDocAdd(type, fn, opts);
    };
    document.removeEventListener = (type, fn, opts) => {
        if (type === 'touchmove' || type === 'pointermove') {
            activeNonPassiveMoves.delete(`${type}:${fn.name || 'anon'}`);
        }
        return origDocRemove(type, fn, opts);
    };

    // Track JSON.parse calls during boot
    let jsonParseCalls = 0;
    const origJsonParse = window.JSON.parse;
    window.JSON.parse = (...args) => {
        jsonParseCalls++;
        return origJsonParse.apply(window.JSON, args);
    };

    let swatchRectCalls = 0;
    let hostRectCalls = 0;
    for (let c = 0; c < cardCount; c++) {
        const host = document.getElementById(`perf-card-${c}`);
        host.getBoundingClientRect = () => {
            hostRectCalls++;
            return { width: 268, height: 78, top: 0, left: 0, right: 268, bottom: 78 };
        };
        host.querySelectorAll('.oyiso-swatch[data-value]').forEach(btn => {
            btn.getBoundingClientRect = () => {
                swatchRectCalls++;
                return { width: 32, height: 32, top: 0, left: 0, right: 32, bottom: 32 };
            };
        });
        host.querySelector('[data-oyiso-auto-more]').getBoundingClientRect = () => ({ width: 32, height: 32, top: 0, left: 0, right: 32, bottom: 32 });
    }

    window.oyisoVariationSwatches = {
        restUrl: 'http://vape.local/wp-json/oyiso/v1/variation-swatches/product/',
        ajaxUrl: 'http://vape.local/wp-admin/admin-ajax.php',
        ajaxAction: 'oyiso_swatch_add_to_cart',
        nonce: 'n',
        cartUrl: 'http://vape.local/cart/',
        settings: { cardMode: 'hybrid', cardLimitMode: 'auto', cardMaxRows: 2, showTooltip: false },
        i18n: { more: 'More', less: 'Less' },
    };

    window.eval(scriptSource);

    // 1. Uniform auto-image swatches measure ONLY 1 swatch per card (24 total, not 24 * 16 = 384)
    assert.equal(swatchRectCalls, cardCount, 'uniform swatch groups must only measure 1 swatch per card');
    assert.equal(hostRectCalls, cardCount);

    // 2. Zero permanent non-passive touchmove/pointermove listeners when idle
    assert.equal(activeNonPassiveMoves.size, 0, 'idle page must not register non-passive touchmove/pointermove listeners on document');

    // 3. Preload JSON must not be parsed synchronously at boot
    assert.equal(jsonParseCalls, 0, 'preload JSON should hydrate lazily on interaction, not at initial boot');

    // 4. Subsequent dynamic init event (e.g. wc_variation_form) must skip already-ready cards with 0 extra reads
    document.dispatchEvent(new window.CustomEvent('wc_variation_form', { bubbles: true }));
    assert.equal(hostRectCalls, cardCount, 'already-ready auto-row cards must not re-measure on unrelated dynamic init events');
    assert.equal(swatchRectCalls, cardCount);

    // 5. Clicking trigger hydrates preload JSON once and opens modal immediately
    document.querySelector('#perf-card-0 [data-oyiso-swatch-trigger="1000"]').click();
    assert.equal(jsonParseCalls, 1);
    assert.ok(document.getElementById('oyiso-swatch-modal').classList.contains('is-open'));

    dom.window.close();
});

test('tooltip caches measured sizes, skips duplicate same-swatch child hovers, avoids blur filters, and isolates layout containment', () => {
    const { window, document } = bootDom(`
        <button id="sw-1" type="button" class="oyiso-swatch" data-oyiso-tooltip="Blueberry Mint"><span class="oyiso-swatch__media"><img id="sw-1-img" src="a.jpg" /></span></button>
        <button id="sw-2" type="button" class="oyiso-swatch" data-oyiso-tooltip="Cherry Cola"><span class="oyiso-swatch__media"><img id="sw-2-img" src="b.jpg" /></span></button>
    `);

    const s1 = document.getElementById('sw-1');
    const s1Img = document.getElementById('sw-1-img');
    const s2 = document.getElementById('sw-2');
    s1.getBoundingClientRect = () => ({ left: 40, top: 100, width: 32, height: 32, right: 72, bottom: 132 });
    s2.getBoundingClientRect = () => ({ left: 80, top: 100, width: 32, height: 32, right: 112, bottom: 132 });

    // Pre-create sizer so we can count exact layout reads
    const sizer = document.createElement('div');
    sizer.id = 'oyiso-swatch-tooltip-sizer';
    document.body.appendChild(sizer);
    let sizerReads = 0;
    sizer.getBoundingClientRect = () => {
        sizerReads++;
        return sizer.textContent === 'Blueberry Mint'
            ? { width: 102, height: 28, left: 0, top: 0, right: 102, bottom: 28 }
            : { width: 84, height: 28, left: 0, top: 0, right: 84, bottom: 28 };
    };

    let s1RectReads = 0;
    s1.getBoundingClientRect = () => {
        s1RectReads++;
        return { left: 40, top: 100, width: 32, height: 32, right: 72, bottom: 132 };
    };

    // First hover on sw-1 measures once
    s1.dispatchEvent(new window.Event('pointerover', { bubbles: true }));
    assert.equal(sizerReads, 1);
    assert.equal(s1RectReads, 1);

    // Moving cursor onto child <img> inside the same swatch must skip redundant measurements
    s1Img.dispatchEvent(new window.Event('pointerover', { bubbles: true }));
    assert.equal(sizerReads, 1, 'child pointerover inside same swatch must not re-measure sizer');
    assert.equal(s1RectReads, 1, 'child pointerover inside same swatch must not re-read target rect');

    // Hover sw-2 measures Cherry Cola once, then returning to sw-1 reuses cached Blueberry Mint size (0 new sizer reads)
    s2.dispatchEvent(new window.Event('pointerover', { bubbles: true }));
    assert.equal(sizerReads, 2);
    s1.dispatchEvent(new window.Event('pointerover', { bubbles: true }));
    assert.equal(sizerReads, 2, 'returning to previously hovered label must hit size cache with 0 sizer reflows');

    // Verify CSS containment & zero blur filter on tooltip text
    const css = fs.readFileSync(
        path.resolve(__dirname, '../../src/plugin-extensions/woocommerce-variation-swatches/assets/swatches.css'),
        'utf8'
    );
    assert.match(css, /\.oyiso-swatch-tooltip\s*\{[^}]*contain:\s*layout\s+style;/);
    assert.match(css, /\.oyiso-swatch-tooltip-sizer\s*\{[^}]*contain:\s*layout\s+style;/);
    assert.match(css, /\.oyiso-swatch-tooltip-sizer\s*\{[^}]*max-width:\s*min\(260px,\s*calc\(100%\s*-\s*16px\)\);/);
    assert.doesNotMatch(css, /\.oyiso-swatch-tooltip__text[^}]*filter:\s*blur\(/, 'tooltip cross-fade must not animate blur filter');
});

test('tooltip clamps strictly within visible viewport excluding scrollbar width', () => {
    const { window, document } = bootDom(`
        <button id="right-edge" type="button" class="oyiso-swatch" data-oyiso-tooltip="Lemon Lime & Watermelon Ice & Black Ice Dragon Fruit Strawberry & Love 66">R</button>
    `);

    // Simulate Windows Chrome: window.innerWidth=1280 includes a 17px scrollbar while clientWidth=1263
    Object.defineProperty(window, 'innerWidth', { value: 1280, configurable: true });
    Object.defineProperty(window, 'innerHeight', { value: 900, configurable: true });
    Object.defineProperty(document.documentElement, 'clientWidth', { value: 1263, configurable: true });
    Object.defineProperty(document.documentElement, 'clientHeight', { value: 900, configurable: true });

    const btn = document.getElementById('right-edge');
    btn.getBoundingClientRect = () => ({ left: 1180, top: 600, width: 32, height: 32, right: 1212, bottom: 632 });

    const sizer = document.createElement('div');
    sizer.id = 'oyiso-swatch-tooltip-sizer';
    sizer.getBoundingClientRect = () => ({ width: 260, height: 48, left: 0, top: 0, right: 260, bottom: 48 });
    document.body.appendChild(sizer);

    btn.dispatchEvent(new window.Event('pointerover', { bubbles: true }));
    const tip = document.getElementById('oyiso-swatch-tooltip');
    const x = parseInt(tip.style.getPropertyValue('--oyiso-tip-x'), 10);
    const tipW = parseInt(tip.style.width, 10);

    assert.equal(tipW, 261);
    assert.ok(x + tipW <= 1263 - 8, `tooltip right edge (${x + tipW}) must stay inside clientWidth - 8 (1255) instead of clipping behind scrollbar`);
});

test('modal add-to-cart in drawer mode keeps modal open, elevates theme cart drawer z-index, writes wc_cart_created, and isolates throwing listeners', async () => {
    const preloaded = {
        '9234': {
            product_id: 9234,
            title: 'WGA 50000 Puffs',
            permalink: 'http://vape.local/product/wga/',
            price_html: '99,00 zł',
            sku: 'W50K',
            image: '',
            attributes: [{
                key: 'attribute_pa_flavors',
                label: 'Flavors',
                style: 'label',
                terms: [{ slug: 'fresh-mint', label: 'Fresh Mint' }],
            }],
            variations: [{
                variation_id: 9255,
                attributes: { attribute_pa_flavors: 'fresh-mint' },
                in_stock: true,
                is_purchasable: true,
            }],
        },
    };

    const { window, document } = bootDom(`
        <div class="cart-widget-side wd-side-hidden"></div>
        <li class="product">
            <a href="#" data-oyiso-swatch-trigger="9234" data-oyiso-swatch-mode="modal">Open</a>
        </li>
        <script type="application/json" id="oyiso-swatch-preload">${JSON.stringify(preloaded)}</script>
    `, {
        settings: { afterAddToCart: 'drawer' },
        onFetch: async () => ({
            ok: true,
            json: async () => ({
                success: true,
                data: {
                    cart_hash: 'hash-woodmart',
                    cart_count: 1,
                    fragments: { 'div.widget_shopping_cart_content': '<div class="widget_shopping_cart_content">1</div>' },
                },
            }),
        }),
    });

    window.wc_cart_fragments_params = {
        fragment_name: 'wc_fragments_test',
        cart_hash_key: 'wc_cart_hash_test',
    };

    window.jQuery = () => ({
        trigger(eventName) {
            if (eventName === 'added_to_cart') {
                document.querySelector('.cart-widget-side').classList.add('wd-opened');
                // Reproduce WoodMart updateCartFragmentsFix.js throwing a bare string
                throw 'No cart_created';
            }
        },
    });

    document.querySelector('[data-oyiso-swatch-trigger="9234"]').click();
    const modal = document.getElementById('oyiso-swatch-modal');
    assert.equal(document.documentElement.classList.contains('oyiso-swatch-modal-open'), true);
    modal.querySelector('[data-oyiso-modal-swatch="attribute_pa_flavors"][data-value="fresh-mint"]').click();
    modal.querySelector('[data-oyiso-modal-submit]').click();
    await new Promise(r => setTimeout(r, 20));

    assert.equal(modal.classList.contains('is-open'), true, 'drawer mode must keep variation modal open for consecutive selections');
    assert.equal(modal.querySelector('[data-oyiso-modal-submit]').disabled, false, 'submit button must leave loading state and be ready for next add');
    assert.equal(modal.querySelector('[data-oyiso-modal-error]').textContent, '', 'throwing third-party listener must not display fake loadError');
    assert.ok(window.sessionStorage.getItem('wc_cart_created'), 'wc_cart_created timestamp must be written alongside cart_hash');

    // Pressing Escape while cart drawer is open on top must NOT close the variation modal underneath
    document.dispatchEvent(new window.KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    assert.equal(modal.classList.contains('is-open'), true, 'Escape should yield to open cart drawer before closing modal');

    // Once cart drawer closes, Escape closes the modal and clears html.oyiso-swatch-modal-open
    document.querySelector('.cart-widget-side').classList.remove('wd-opened');
    document.dispatchEvent(new window.KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    assert.equal(modal.classList.contains('is-open'), false);
    assert.equal(document.documentElement.classList.contains('oyiso-swatch-modal-open'), false);

    const css = fs.readFileSync(
        path.resolve(__dirname, '../../src/plugin-extensions/woocommerce-variation-swatches/assets/swatches.css'),
        'utf8'
    );
    assert.match(css, /html\.oyiso-swatch-modal-open \.wd-close-side\.wd-close-side-opened\s*\{\s*z-index:\s*170025\s*!important;/);
    assert.match(css, /html\.oyiso-swatch-modal-open \.cart-widget-side[\s\S]*?z-index:\s*170030\s*!important;/);
});

test('modal scroll lock uses overflow:hidden + scrollbar-gutter:stable without body:fixed or window.scrollTo reset', () => {
    const preloaded = {
        '9234': { product_id: 9234, title: 'WGA 50000', permalink: 'http://vape.local/p/', price_html: '$10', attributes: [], variations: [] },
    };
    const { window, document } = bootDom(`
        <a href="#" data-oyiso-swatch-trigger="9234" data-oyiso-swatch-mode="modal">Open</a>
        <script type="application/json" id="oyiso-swatch-preload">${JSON.stringify(preloaded)}</script>
    `);

    Object.defineProperty(window, 'innerWidth', { value: 1280, configurable: true });
    Object.defineProperty(document.documentElement, 'clientWidth', { value: 1263, configurable: true });
    let scrollToCalls = 0;
    window.scrollTo = () => { scrollToCalls++; };

    document.querySelector('[data-oyiso-swatch-trigger="9234"]').click();
    assert.equal(document.documentElement.classList.contains('oyiso-swatch-scroll-lock'), true);
    assert.equal(document.documentElement.style.getPropertyValue('--oyiso-scrollbar-w'), '17px');

    document.dispatchEvent(new window.KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    assert.equal(document.documentElement.classList.contains('oyiso-swatch-scroll-lock'), false);
    assert.equal(document.documentElement.style.getPropertyValue('--oyiso-scrollbar-w'), '');
    assert.equal(scrollToCalls, 0, 'closing modal must never call window.scrollTo and trigger sticky header animations');

    const css = fs.readFileSync(
        path.resolve(__dirname, '../../src/plugin-extensions/woocommerce-variation-swatches/assets/swatches.css'),
        'utf8'
    );
    assert.match(css, /html\.oyiso-swatch-scroll-lock\s*\{[^}]*overflow:\s*hidden\s*!important;[^}]*scrollbar-gutter:\s*stable\s*!important;/);
    assert.doesNotMatch(css, /html\.oyiso-swatch-scroll-lock\s+body\s*\{[^}]*position:\s*fixed/, 'must not use body position:fixed scroll lock');
    assert.match(css, /\.oyiso-swatch-modal__backdrop\s*\{[^}]*touch-action:\s*none;/);
});

test('modal view switcher toggles between small grid (default), large grid, and list while preserving selection and persisting preference', () => {
    const preloaded = {
        '7701': {
            product_id: 7701,
            title: 'WGA 50000 Puffs',
            permalink: 'http://vape.local/product/wga/',
            price_html: '99,00 zł',
            sku: 'W50K',
            image: 'http://vape.local/parent-600.webp',
            attributes: [{
                key: 'attribute_pa_flavors',
                label: 'Flavors',
                style: 'auto_image',
                terms: [
                    { slug: 'fresh-mint', label: 'Fresh Mint', image: 'http://vape.local/mint-150.webp', catalog_image: 'http://vape.local/mint-600.webp' },
                    { slug: 'berry-ice', label: 'Berry Ice & Dragon Fruit', image: 'http://vape.local/berry-150.webp', catalog_image: 'http://vape.local/berry-600.webp' },
                ],
            }],
            variations: [
                { variation_id: 7711, attributes: { attribute_pa_flavors: 'fresh-mint' }, in_stock: true, is_purchasable: true },
                { variation_id: 7712, attributes: { attribute_pa_flavors: 'berry-ice' }, in_stock: false, is_purchasable: true },
            ],
        },
        '7702': {
            product_id: 7702,
            title: 'Text Only Tee',
            permalink: 'http://vape.local/product/tee/',
            price_html: '49,00 zł',
            sku: 'TEE',
            image: '',
            attributes: [{
                key: 'attribute_pa_size',
                label: 'Size',
                style: 'label',
                terms: [
                    { slug: 'm', label: 'M' },
                    { slug: 'l', label: 'L' },
                ],
            }],
            variations: [
                { variation_id: 7721, attributes: { attribute_pa_size: 'm' }, in_stock: true, is_purchasable: true },
                { variation_id: 7722, attributes: { attribute_pa_size: 'l' }, in_stock: true, is_purchasable: true },
            ],
        },
    };

    const { window, document } = bootDom(`
        <a href="#" data-oyiso-swatch-trigger="7701" data-oyiso-swatch-mode="modal">Open Visual</a>
        <a href="#" data-oyiso-swatch-trigger="7702" data-oyiso-swatch-mode="modal">Open Text</a>
        <script type="application/json" id="oyiso-swatch-preload">${JSON.stringify(preloaded)}</script>
    `);

    document.querySelector('[data-oyiso-swatch-trigger="7701"]').click();
    const modal = document.getElementById('oyiso-swatch-modal');

    // Default view is small grid, and single-attribute heading is pinned outside scroll body so top fade never dims it
    assert.equal(modal.getAttribute('data-oyiso-modal-view'), 'small');
    assert.ok(modal.querySelector('.oyiso-swatches--view-small'), 'default view must render small grid');
    const pinnedHead = modal.querySelector('.oyiso-swatch-modal__pinned-head');
    assert.ok(pinnedHead && !modal.querySelector('.oyiso-swatch-modal__body').contains(pinnedHead), 'single-attribute heading must be pinned above scroll body');
    const switcher = pinnedHead.querySelector('.oyiso-swatch-view-switch');
    assert.ok(switcher && switcher.querySelector('.oyiso-swatch-view-switch__thumb'), 'switcher renders sliding thumb indicator');
    assert.equal(switcher.style.getPropertyValue('--oyiso-view-idx'), '0');
    assert.equal(modal.querySelector('[data-oyiso-modal-view="small"]').getAttribute('aria-pressed'), 'true');
    assert.equal(modal.querySelectorAll('.oyiso-swatch-view-switch__btn').length, 3);

    // Select a flavor before switching views (selected label updates inside pinned header)
    modal.querySelector('[data-oyiso-modal-swatch="attribute_pa_flavors"][data-value="fresh-mint"]').click();
    assert.equal(modal.querySelector('[data-value="fresh-mint"]').getAttribute('aria-checked'), 'true');
    assert.equal(pinnedHead.querySelector('[data-oyiso-modal-group-val]').textContent, 'Fresh Mint', 'pinned header reflects selected value');

    // Switch to large grid (switcher node stays mounted so CSS thumb slides smoothly)
    modal.querySelector('[data-oyiso-modal-view="large"]').click();
    assert.equal(modal.querySelector('.oyiso-swatch-view-switch'), switcher, 'view switcher DOM must stay mounted so sliding thumb animates');
    assert.equal(switcher.style.getPropertyValue('--oyiso-view-idx'), '1');
    assert.equal(modal.getAttribute('data-oyiso-modal-view'), 'large');
    assert.equal(window.localStorage.getItem('oyiso_swatch_modal_view'), 'large');
    assert.ok(modal.querySelector('.oyiso-swatches--view-large'), 'large view class must be applied');
    const lgCard = modal.querySelector('.oyiso-swatch--card-lg[data-value="fresh-mint"]');
    assert.ok(lgCard, 'large view renders .oyiso-swatch--card-lg cards');
    assert.equal(lgCard.getAttribute('aria-checked'), 'true', 'selection persists across view switch');
    assert.equal(lgCard.querySelector('img').getAttribute('src'), 'http://vape.local/mint-600.webp', 'large view prefers high-res catalog_image');
    assert.equal(lgCard.hasAttribute('data-oyiso-tooltip'), false, 'large cards display name below image so hover tooltip is omitted');

    // Switch to list view
    modal.querySelector('[data-oyiso-modal-view="list"]').click();
    assert.equal(modal.querySelector('.oyiso-swatch-view-switch'), switcher, 'view switcher DOM remains mounted on list switch');
    assert.equal(switcher.style.getPropertyValue('--oyiso-view-idx'), '2');
    assert.equal(modal.getAttribute('data-oyiso-modal-view'), 'list');
    assert.equal(window.localStorage.getItem('oyiso_swatch_modal_view'), 'list');
    assert.ok(modal.querySelector('.oyiso-swatches--view-list'), 'list view class must be applied');
    const selectedRow = modal.querySelector('.oyiso-swatch--row[data-value="fresh-mint"]');
    const oosRow = modal.querySelector('.oyiso-swatch--row[data-value="berry-ice"]');
    assert.ok(selectedRow && selectedRow.classList.contains('is-selected'), 'selected row preserves is-selected state');
    assert.ok(oosRow && oosRow.classList.contains('is-oos') && !oosRow.classList.contains('is-unavailable') && !oosRow.disabled, 'OOS variation stays selectable in list view');
    assert.ok(oosRow.querySelector('.oyiso-swatch__row-oos'), 'list rows render OOS status label');

    // Scroll fade overlays on non-scrolling body-wrap toggle data-fade-top / data-fade-bottom (Safari-safe, no masked scroll layers)
    const wrapEl = modal.querySelector('.oyiso-swatch-modal__body-wrap');
    const bodyEl = modal.querySelector('.oyiso-swatch-modal__body');
    assert.ok(wrapEl && wrapEl.contains(bodyEl), 'scroll body must be wrapped inside .oyiso-swatch-modal__body-wrap');
    Object.defineProperty(bodyEl, 'clientHeight', { value: 300, configurable: true });
    Object.defineProperty(bodyEl, 'scrollHeight', { value: 600, configurable: true });
    bodyEl.scrollTop = 0;
    bodyEl.dispatchEvent(new window.Event('scroll'));
    assert.equal(wrapEl.getAttribute('data-fade-top'), null, 'top fade hidden at scrollTop=0');
    assert.equal(wrapEl.getAttribute('data-fade-bottom'), 'true', 'bottom fade shown when overflow exists below');

    bodyEl.scrollTop = 120;
    bodyEl.dispatchEvent(new window.Event('scroll'));
    assert.equal(wrapEl.getAttribute('data-fade-top'), 'true', 'top fade shown after scrolling down');
    assert.equal(wrapEl.getAttribute('data-fade-bottom'), 'true', 'bottom fade shown mid-scroll');

    bodyEl.scrollTop = 300;
    bodyEl.dispatchEvent(new window.Event('scroll'));
    assert.equal(wrapEl.getAttribute('data-fade-top'), 'true', 'top fade stays on at bottom');
    assert.equal(wrapEl.getAttribute('data-fade-bottom'), null, 'bottom fade clears at scroll bottom');

    // Pure text-only product omits visual view switcher cleanly
    document.querySelector('[data-oyiso-swatch-trigger="7702"]').click();
    assert.equal(modal.querySelector('.oyiso-swatch-view-switch'), null, 'pure text-only products omit visual grid switcher');
    assert.ok(modal.querySelector('.oyiso-swatches--view-small'), 'text-only modal renders clean compact pills');

    const css = fs.readFileSync(
        path.resolve(__dirname, '../../src/plugin-extensions/woocommerce-variation-swatches/assets/swatches.css'),
        'utf8'
    );
    assert.match(css, /\.oyiso-swatch-modal__dialog\s*\{[^}]*max-height:\s*min\(560px,\s*84dvh\);/);
    assert.match(css, /\.oyiso-swatch-modal__body-wrap\[data-fade-top="true"\]::before/);
    assert.doesNotMatch(css, /@property\s+--oyiso-swatch-fade-top/, 'must use overlay fade pseudo-elements instead of @property + mask-image for Safari compatibility');
    assert.match(css, /@supports\s*\(color:\s*color-mix\(in srgb,\s*red 50%,\s*white\)\)/, 'color-mix tokens must be guarded with @supports fallbacks for Safari < 16.2');
    assert.match(css, /@media\s*\(max-width:\s*639px\),\s*\(hover:\s*none\)\s*and\s*\(pointer:\s*coarse\)\s*\{\s*\.oyiso-swatch-modal \.oyiso-swatch-qty__val\s*\{\s*font-size:\s*16px\s*!important;/, 'touch quantity input must use 16px font-size to prevent iOS Safari auto-zoom');
    assert.match(css, /\.oyiso-swatch-view-switch__thumb\s*\{[^}]*translate3d\(calc\(var\(--oyiso-view-idx,\s*0\)\s*\*\s*28px\)/);
});

test('auto dark/light surface detection adapts cards, tooltips, and modal to page and section luminance', () => {
    const preloaded = {
        '8801': {
            product_id: 8801,
            title: 'Dark Theme Vape',
            permalink: 'http://vape.local/p/',
            price_html: '89,00 zł',
            attributes: [{
                key: 'attribute_pa_flavors',
                label: 'Flavors',
                style: 'label',
                terms: [{ slug: 'mint', label: 'Mint' }],
            }],
            variations: [{ variation_id: 8811, attributes: { attribute_pa_flavors: 'mint' }, in_stock: true, is_purchasable: true }],
        },
    };

    const { window, document } = bootDom(`
        <section id="light-sec" style="background-color: rgb(255, 255, 255);">
            <li class="product" id="light-card">
                <div class="oyiso-card-swatches oyiso-card-swatches--hybrid" data-oyiso-card-swatches="8801" data-oyiso-theme="auto">
                    <div class="oyiso-swatches oyiso-swatches--card">
                        <button type="button" class="oyiso-swatch oyiso-swatch--label" data-value="mint" data-oyiso-tooltip="Mint">Mint</button>
                    </div>
                </div>
                <a href="#" id="light-trigger" data-oyiso-swatch-trigger="8801" data-oyiso-swatch-mode="modal">Select</a>
            </li>
        </section>
        <section id="dark-sec" style="background-color: rgb(20, 23, 30);">
            <li class="product" id="dark-card">
                <div class="oyiso-card-swatches oyiso-card-swatches--hybrid" data-oyiso-card-swatches="8801" data-oyiso-theme="auto">
                    <div class="oyiso-swatches oyiso-swatches--card">
                        <button type="button" class="oyiso-swatch oyiso-swatch--label" id="dark-swatch" data-value="mint" data-oyiso-tooltip="Mint">Mint</button>
                    </div>
                </div>
                <a href="#" id="dark-trigger" data-oyiso-swatch-trigger="8801" data-oyiso-swatch-mode="modal">Select</a>
            </li>
        </section>
        <script type="application/json" id="oyiso-swatch-preload">${JSON.stringify(preloaded)}</script>
    `, { settings: { themeMode: 'auto' } });

    const lightBox = document.querySelector('#light-card .oyiso-card-swatches');
    const darkBox = document.querySelector('#dark-card .oyiso-card-swatches');
    assert.equal(lightBox.getAttribute('data-oyiso-theme'), 'light', 'white surface card resolves to light');
    assert.equal(darkBox.getAttribute('data-oyiso-theme'), 'dark', 'dark surface card resolves to dark');

    // Hovering a dark-card swatch syncs tooltip theme to dark
    const darkSwatch = document.getElementById('dark-swatch');
    darkSwatch.getBoundingClientRect = () => ({ left: 100, top: 100, width: 32, height: 32, right: 132, bottom: 132 });
    darkSwatch.dispatchEvent(new window.Event('pointerover', { bubbles: true }));
    assert.equal(document.getElementById('oyiso-swatch-tooltip').getAttribute('data-oyiso-theme'), 'dark');

    // Opening modal from dark card inherits dark theme; opening from light card inherits light theme
    document.getElementById('dark-trigger').click();
    assert.equal(document.getElementById('oyiso-swatch-modal').getAttribute('data-oyiso-theme'), 'dark');

    document.getElementById('light-trigger').click();
    assert.equal(document.getElementById('oyiso-swatch-modal').getAttribute('data-oyiso-theme'), 'light');

    // Explicit CSS dark theme coverage check
    const css = fs.readFileSync(
        path.resolve(__dirname, '../../src/plugin-extensions/woocommerce-variation-swatches/assets/swatches.css'),
        'utf8'
    );
    assert.match(css, /\[data-oyiso-theme="dark"\][\s\S]*?--oyiso-swatch-modal-bg:\s*#14171e;/);
    assert.match(css, /body\.woodmart-dark[\s\S]*?\[data-oyiso-theme="auto"\]/);
});

test('explicit themeMode dark/light overrides surface luminance detection', () => {
    const { document } = bootDom(`
        <section style="background-color: rgb(255, 255, 255);">
            <div class="oyiso-card-swatches oyiso-card-swatches--hybrid" data-oyiso-card-swatches="1" data-oyiso-theme="dark"></div>
        </section>
    `, { settings: { themeMode: 'dark' } });

    assert.equal(document.querySelector('.oyiso-card-swatches').getAttribute('data-oyiso-theme'), 'dark');
});

test('iOS Safari touchmove guard prevents background scroll bleed on non-scrollable modal areas while allowing overflowing body scroll', () => {
    const preloaded = {
        '9901': {
            product_id: 9901,
            title: 'Safari Test Vape',
            permalink: 'http://vape.local/p/',
            price_html: '89,00 zł',
            attributes: [{
                key: 'attribute_pa_flavors',
                label: 'Flavors',
                style: 'label',
                terms: [{ slug: 'mint', label: 'Mint' }],
            }],
            variations: [{ variation_id: 9911, attributes: { attribute_pa_flavors: 'mint' }, in_stock: true, is_purchasable: true }],
        },
    };

    const { window, document } = bootDom(`
        <a href="#" data-oyiso-swatch-trigger="9901" data-oyiso-swatch-mode="modal">Open</a>
        <script type="application/json" id="oyiso-swatch-preload">${JSON.stringify(preloaded)}</script>
    `);

    document.querySelector('[data-oyiso-swatch-trigger="9901"]').click();
    const modal = document.getElementById('oyiso-swatch-modal');
    const bodyEl = modal.querySelector('.oyiso-swatch-modal__body');
    const footerEl = modal.querySelector('.oyiso-swatch-modal__footer');

    // Non-overflowing body blocks touchmove so iOS Safari does not scroll background page
    Object.defineProperty(bodyEl, 'clientHeight', { value: 260, configurable: true });
    Object.defineProperty(bodyEl, 'scrollHeight', { value: 260, configurable: true });
    const evNonScroll = new window.Event('touchmove', { bubbles: true, cancelable: true });
    bodyEl.dispatchEvent(evNonScroll);
    assert.equal(evNonScroll.defaultPrevented, true, 'non-overflowing modal body must prevent touchmove bleed on iOS');

    // Footer touchmove is always blocked while open
    const evFooter = new window.Event('touchmove', { bubbles: true, cancelable: true });
    footerEl.dispatchEvent(evFooter);
    assert.equal(evFooter.defaultPrevented, true, 'modal footer touchmove must be prevented on iOS');

    // Overflowing body allows native touch scrolling
    Object.defineProperty(bodyEl, 'scrollHeight', { value: 600, configurable: true });
    const evScrollable = new window.Event('touchmove', { bubbles: true, cancelable: true });
    bodyEl.dispatchEvent(evScrollable);
    assert.equal(evScrollable.defaultPrevented, false, 'overflowing modal body must keep native iOS touch scrolling');

    // Closing modal unbinds touchmove guard cleanly
    document.dispatchEvent(new window.KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    const evAfterClose = new window.Event('touchmove', { bubbles: true, cancelable: true });
    footerEl.dispatchEvent(evAfterClose);
    assert.equal(evAfterClose.defaultPrevented, false, 'closing modal must unbind touchmove guard');
});

test('modal allows selecting OOS variations to preview image/price/SKU across all views while disabling truly missing combos and oosBehavior=hide', async () => {
    const preloaded = {
        '9951': {
            product_id: 9951,
            title: 'Fumot Tornado 9000',
            permalink: 'http://vape.local/product/fumot-9000/',
            price_html: '75,00 zł',
            sku: '9K',
            image: 'http://vape.local/parent.jpg',
            attributes: [{
                key: 'attribute_pa_flavors',
                label: 'Flavors',
                style: 'auto_image',
                terms: [
                    { slug: 'blue-razz', label: 'Blue Razz', image: 'http://vape.local/blue-150.jpg', catalog_image: 'http://vape.local/blue-600.jpg' },
                    { slug: 'straw-mango', label: 'Straw Mango', image: 'http://vape.local/mango-150.jpg', catalog_image: 'http://vape.local/mango-600.jpg' },
                    { slug: 'ghost-flavor', label: 'Ghost Flavor', image: 'http://vape.local/ghost-150.jpg', catalog_image: 'http://vape.local/ghost-600.jpg' },
                ],
            }],
            variations: [
                { variation_id: 99511, attributes: { attribute_pa_flavors: 'blue-razz' }, price_html: '75,00 zł', sku: '9K-BR', image: 'http://vape.local/blue-600.jpg', in_stock: true, is_purchasable: true, availability_html: 'In stock', min_qty: 1, max_qty: 20 },
                { variation_id: 99512, attributes: { attribute_pa_flavors: 'straw-mango' }, price_html: '79,00 zł', sku: '9K-SM', image: 'http://vape.local/mango-600.jpg', in_stock: false, is_purchasable: true, availability_html: 'Out of stock', min_qty: 1, max_qty: 20 },
            ],
        },
    };

    const { document, fetchCalls } = bootDom(`
        <a href="#" data-oyiso-swatch-trigger="9951" data-oyiso-swatch-mode="modal">Open</a>
        <script type="application/json" id="oyiso-swatch-preload">${JSON.stringify(preloaded)}</script>
    `);

    document.querySelector('[data-oyiso-swatch-trigger="9951"]').click();
    const modal = document.getElementById('oyiso-swatch-modal');

    const inStockBtn = modal.querySelector('[data-value="blue-razz"]');
    const oosBtn = modal.querySelector('[data-value="straw-mango"]');
    const missingBtn = modal.querySelector('[data-value="ghost-flavor"]');

    // Existing OOS swatch is selectable; non-existent variation remains disabled & unavailable
    assert.equal(oosBtn.disabled, false);
    assert.ok(oosBtn.classList.contains('is-oos'));
    assert.equal(oosBtn.classList.contains('is-unavailable'), false);
    assert.equal(oosBtn.getAttribute('data-oyiso-tooltip'), 'Straw Mango (Out of stock)');

    assert.equal(missingBtn.disabled, true);
    assert.ok(missingBtn.classList.contains('is-unavailable'));
    assert.equal(missingBtn.classList.contains('is-oos'), false);
    assert.equal(missingBtn.getAttribute('data-oyiso-tooltip'), 'Ghost Flavor (Unavailable)');

    // Clicking OOS swatch selects it and previews image, price, SKU, stock badge while disabling qty & submit
    oosBtn.click();
    assert.ok(oosBtn.classList.contains('is-selected'));
    assert.equal(oosBtn.getAttribute('aria-checked'), 'true');
    assert.equal(modal.querySelector('[data-oyiso-modal-group-val]').textContent, 'Straw Mango');
    assert.equal(modal.querySelector('[data-oyiso-modal-img]').getAttribute('src'), 'http://vape.local/mango-600.jpg');
    assert.equal(modal.querySelector('[data-oyiso-modal-price]').innerHTML, '79,00 zł');
    assert.equal(modal.querySelector('[data-oyiso-modal-sku]').textContent, 'SKU: 9K-SM');
    assert.equal(modal.querySelector('[data-oyiso-modal-stock]').textContent, 'Out of stock');
    assert.ok(modal.querySelector('[data-oyiso-modal-stock]').classList.contains('is-oos'));
    assert.ok(modal.querySelector('.oyiso-swatch-qty').classList.contains('is-disabled'));
    assert.equal(modal.querySelector('[data-oyiso-modal-qty-val]').disabled, true);
    assert.equal(modal.querySelector('[data-oyiso-modal-qty="-1"]').disabled, true);
    assert.equal(modal.querySelector('[data-oyiso-modal-qty="1"]').disabled, true);
    const submitBtn = modal.querySelector('[data-oyiso-modal-submit]');
    assert.equal(submitBtn.disabled, true);
    assert.equal(submitBtn.textContent, 'Out of stock');

    // Defense-in-depth: even clicking submit after force-enabling never posts an OOS variation
    submitBtn.disabled = false;
    submitBtn.click();
    await new Promise(r => setTimeout(r, 15));
    assert.equal(fetchCalls.length, 0);

    // Switching to Large grid and List view preserves OOS selection
    modal.querySelector('[data-oyiso-modal-view="large"]').click();
    const lgOos = modal.querySelector('.oyiso-swatch--card-lg[data-value="straw-mango"]');
    assert.ok(lgOos && lgOos.classList.contains('is-oos') && lgOos.classList.contains('is-selected') && !lgOos.disabled);

    modal.querySelector('[data-oyiso-modal-view="list"]').click();
    const rowOos = modal.querySelector('.oyiso-swatch--row[data-value="straw-mango"]');
    const rowMissing = modal.querySelector('.oyiso-swatch--row[data-value="ghost-flavor"]');
    assert.ok(rowOos && rowOos.classList.contains('is-oos') && rowOos.classList.contains('is-selected') && !rowOos.disabled);
    assert.equal(rowOos.querySelector('.oyiso-swatch__row-oos').textContent, 'Out of stock');
    assert.ok(rowMissing && rowMissing.classList.contains('is-unavailable') && rowMissing.disabled);
    assert.equal(rowMissing.querySelector('.oyiso-swatch__row-oos').textContent, 'Unavailable');

    // Clicking selected OOS swatch again deselects it and restores parent defaults & Choose options label
    rowOos.click();
    assert.equal(modal.querySelector('[data-value="straw-mango"]').classList.contains('is-selected'), false);
    assert.equal(modal.querySelector('[data-oyiso-modal-img]').getAttribute('src'), 'http://vape.local/parent.jpg');
    assert.equal(modal.querySelector('[data-oyiso-modal-submit]').textContent, 'Please select options');

    // Clicking in-stock swatch re-enables qty & Add to cart
    modal.querySelector('[data-value="blue-razz"]').click();
    assert.equal(modal.querySelector('[data-oyiso-modal-submit]').disabled, false);
    assert.equal(modal.querySelector('[data-oyiso-modal-submit]').textContent, 'Add to cart');
    assert.equal(modal.querySelector('[data-oyiso-modal-qty-val]').disabled, false);

    // When oosBehavior is 'hide', OOS swatches remain disabled and OOS preselect is ignored
    const hiddenDom = bootDom(`
        <li class="product">
            <div class="oyiso-card-swatches oyiso-card-swatches--hybrid" data-oyiso-card-swatches="9951" data-oyiso-mode="hybrid">
                <div class="oyiso-swatches oyiso-swatches--card" data-oyiso-attr="attribute_pa_flavors">
                    <button type="button" class="oyiso-swatch is-oos" data-value="straw-mango">Straw Mango</button>
                </div>
            </div>
            <a href="#" data-oyiso-swatch-trigger="9951" data-oyiso-swatch-mode="modal">Open</a>
        </li>
        <script type="application/json" id="oyiso-swatch-preload">${JSON.stringify(preloaded)}</script>
    `, { settings: { oosBehavior: 'hide' } });

    hiddenDom.document.querySelector('[data-value="straw-mango"]').click();
    hiddenDom.document.querySelector('[data-oyiso-swatch-trigger="9951"]').click();
    const hiddenModal = hiddenDom.document.getElementById('oyiso-swatch-modal');
    const hiddenOos = hiddenModal.querySelector('[data-value="straw-mango"]');
    assert.equal(hiddenOos.disabled, true);
    assert.equal(hiddenOos.classList.contains('is-selected'), false);

    // Verify CSS grants selected OOS swatches the accent ring and preserves list-view radio when selected
    const css = fs.readFileSync(
        path.resolve(__dirname, '../../src/plugin-extensions/woocommerce-variation-swatches/assets/swatches.css'),
        'utf8'
    );
    assert.match(css, /\.oyiso-swatches \.oyiso-swatch\.is-oos\.is-selected[\s\S]*?border-color:\s*var\(--oyiso-swatch-accent\)\s*!important;/);
    assert.match(css, /\.oyiso-swatch--row\.is-oos:not\(\.is-selected\)\s+\.oyiso-swatch__radio/);
});
