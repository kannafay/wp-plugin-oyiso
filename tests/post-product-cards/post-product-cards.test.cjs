const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { JSDOM } = require('jsdom');

const repo = path.resolve(__dirname, '../..');
const wpRoot = process.env.OYISO_WORDPRESS_ROOT || path.resolve(repo, '../../..');
const metaboxBundle = fs.readFileSync(
    path.join(repo, 'src/plugin-extensions/woocommerce-post-product-cards/assets/post-product-cards-metabox.js'),
    'utf8'
);
const frontendCss = fs.readFileSync(
    path.join(repo, 'src/plugin-extensions/woocommerce-post-product-cards/assets/post-product-cards.css'),
    'utf8'
);
const reactScripts = ['vendor/react.min.js', 'vendor/react-dom.min.js', 'vendor/react-jsx-runtime.min.js', 'escape-html.min.js', 'element.min.js']
    .map(file => {
        const source = fs.readFileSync(path.join(wpRoot, 'wp-includes/js/dist', file), 'utf8');
        return file === 'vendor/react-jsx-runtime.min.js' ? source + '\nwindow.ReactJSXRuntime = ReactJSXRuntime;' : source;
    });

test('Post Product Cards metabox searches products, selects specific variations, reorders, sets badge & syncs JSON payload', async t => {
    const dom = new JSDOM(`<!doctype html><html><body>
        <form id="post">
            <input type="hidden" id="oyiso-ppc-payload" name="oyiso_post_product_cards_payload" value="{}" />
            <div id="oyiso-post-product-cards-root"></div>
        </form>
    </body></html>`, {
        url: 'http://vape.local/wp-admin/post.php?post=12&action=edit',
        pretendToBeVisual: true,
        runScripts: 'outside-only',
    });
    t.after(() => dom.window.close());

    const { window } = dom;
    const { document, Event } = window;
    window.matchMedia = () => ({ matches: false, addEventListener() {}, removeEventListener() {} });

    window.fetch = async () => ({
        ok: true,
        async json() {
            return {
                success: true,
                data: {
                    products: [
                        {
                            id: 21912,
                            type: 'variable',
                            title: 'Hifancy Dream 45K',
                            sku: 'HF-45K',
                            priceText: '69,00 zł',
                            inStock: true,
                            thumb: 'http://vape.local/img/p.jpg',
                            permalink: 'http://vape.local/product/hifancy/',
                            variationCount: 2,
                            variations: [
                                { id: 21917, label: 'Black Dragon Ice', sku: 'HF-BDI', priceText: '69,00 zł', inStock: true, thumb: 'http://vape.local/img/v1.jpg' },
                                { id: 21918, label: 'Blue Ranch Burst', sku: 'HF-BRB', priceText: '72,00 zł', inStock: true, thumb: 'http://vape.local/img/v2.jpg' },
                            ],
                        },
                        {
                            id: 30001,
                            type: 'simple',
                            title: 'Classic Charger',
                            sku: 'CHG-01',
                            priceText: '19,00 zł',
                            inStock: true,
                            thumb: '',
                            permalink: 'http://vape.local/product/charger/',
                            variationCount: 0,
                            variations: [],
                        },
                    ],
                },
            };
        },
    });

    window.oyisoPostProductCards = {
        ajaxUrl: 'http://vape.local/wp-admin/admin-ajax.php',
        searchAction: 'oyiso_post_product_cards_search',
        searchNonce: 'nonce-123',
        maxItems: 12,
        placement: 'default',
        sectionTitle: '',
        globalPlacement: 'smart_inline',
        globalPlacementLabel: '智能穿插',
        items: [],
        shortcode: '[oyiso_product_cards]',
        settingsUrl: 'http://vape.local/wp-admin/plugins.php?page=oyiso#tab=shop/storefront-display',
    };

    for (const src of reactScripts) window.eval(src);
    window.eval(metaboxBundle);
    await new Promise(r => setTimeout(r, 60));

    assert.ok(document.querySelector('[data-oyiso-ppc-metabox="ready"]'), 'metabox mounts cleanly');

    // Focus search box -> loads products
    const searchInput = document.querySelector('input[aria-label="搜索商品"]');
    searchInput.focus();
    searchInput.dispatchEvent(new Event('focus', { bubbles: true }));
    await new Promise(r => setTimeout(r, 80));

    // Expand variations for Hifancy Dream 45K and add variation 21917 + simple product 30001
    const pickVarBtn = Array.from(document.querySelectorAll('.oyiso-ppc-mb-mini-btn')).find(b => b.textContent.includes('选变体'));
    assert.ok(pickVarBtn, 'variable product exposes 选变体 toggle');
    pickVarBtn.click();
    await new Promise(r => setTimeout(r, 40));

    const varAddButtons = Array.from(document.querySelectorAll('.oyiso-ppc-mb-var-row .oyiso-ppc-mb-mini-btn'));
    assert.equal(varAddButtons.length, 2, 'renders both variation rows');
    varAddButtons[0].click();
    await new Promise(r => setTimeout(r, 30));

    const simpleAddBtn = Array.from(document.querySelectorAll('.oyiso-ppc-mb-result-row .oyiso-ppc-mb-mini-btn'))
        .find(b => b.textContent.trim() === '添加');
    assert.ok(simpleAddBtn, 'simple product shows 添加 button');
    simpleAddBtn.click();
    await new Promise(r => setTimeout(r, 40));

    // Set custom badge on first item
    const badgeInput = document.querySelector('input[aria-label="卡片角标"]');
    const inputSetter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value').set;
    inputSetter.call(badgeInput, '编辑推荐');
    badgeInput.dispatchEvent(new Event('input', { bubbles: true }));
    await new Promise(r => setTimeout(r, 30));

    // Verify hidden payload JSON synced accurately
    const hidden = document.getElementById('oyiso-ppc-payload');
    let payload = JSON.parse(hidden.value);
    assert.equal(payload.items.length, 2);
    assert.deepEqual(payload.items[0], { product_id: 21912, variation_id: 21917, badge: '编辑推荐' });
    assert.deepEqual(payload.items[1], { product_id: 30001, variation_id: 0, badge: '' });

    // One-click insert into Oyiso Post Editor (declarative single-item shortcode & batch independent cards)
    const insertedCalls = [];
    const batchInsertedCalls = [];
    window.oyisoPostEditorApi = {
        insertProductCardShortcode(code, hints) {
            insertedCalls.push({ code, hints });
            return true;
        },
        insertProductCardShortcodes(entries) {
            batchInsertedCalls.push(entries);
            return true;
        },
    };
    const insertItemBtns = document.querySelectorAll('button[aria-label="插入到正文光标处"]');
    assert.equal(insertItemBtns.length, 2, 'each selected item exposes 插入到正文光标处 button');
    insertItemBtns[0].click();
    await new Promise(r => setTimeout(r, 20));
    assert.equal(
        insertedCalls[0].code,
        '[oyiso_product_cards id="21912" variation="21917" badge="编辑推荐"]',
        'inserts AI-friendly declarative shortcode for the selected product+variation+badge'
    );
    assert.equal(insertedCalls[0].hints?.[0]?.title, 'Hifancy Dream 45K', 'passes instant preview hint to editor');

    const insertAllBtn = document.querySelector('button[aria-label="全部插入正文"]');
    assert.ok(insertAllBtn, 'footer exposes 全部插入正文 button when items exist');
    assert.match(insertAllBtn.textContent, /逐个插入/, 'multiple selected products label footer action as 逐个插入');
    insertAllBtn.click();
    await new Promise(r => setTimeout(r, 20));
    assert.equal(batchInsertedCalls.length, 1, 'footer calls insertProductCardShortcodes for multiple items');
    assert.deepEqual(
        Array.from(batchInsertedCalls[0], e => e.shortcode),
        [
            '[oyiso_product_cards id="21912" variation="21917" badge="编辑推荐"]',
            '[oyiso_product_cards id="30001"]',
        ],
        'inserts each selected product as its own independent single-product shortcode'
    );

    // Fallback insertion directly into classic #content textarea when Oyiso editor API is absent
    delete window.oyisoPostEditorApi;
    const classicTextarea = document.createElement('textarea');
    classicTextarea.id = 'content';
    classicTextarea.value = '<p>Intro paragraph</p>';
    document.getElementById('post').appendChild(classicTextarea);
    insertItemBtns[1].click();
    await new Promise(r => setTimeout(r, 20));
    assert.match(classicTextarea.value, /\[oyiso_product_cards id="30001"\]/, 'falls back to inserting declarative shortcode into classic #content textarea');

    // Reorder: move second item up -> order flips
    const upButtons = document.querySelectorAll('button[aria-label="上移"]');
    upButtons[1].click();
    await new Promise(r => setTimeout(r, 30));
    payload = JSON.parse(hidden.value);
    assert.equal(payload.items[0].product_id, 30001, 'reordering moves item up cleanly');
    assert.equal(payload.items[1].variation_id, 21917);

    // Remove first item
    document.querySelector('button[aria-label="移除"]').click();
    await new Promise(r => setTimeout(r, 30));
    payload = JSON.parse(hidden.value);
    assert.equal(payload.items.length, 1);
    assert.equal(payload.items[0].variation_id, 21917);

    // Verify all 6 templates + dark theme CSS exist in frontend stylesheet
    for (const tpl of ['showcase', 'minimal', 'spotlight', 'compact', 'glass']) {
        assert.match(frontendCss, new RegExp(`data-template="${tpl}"`));
    }
    assert.match(frontendCss, /data-theme="dark"/);
});
