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

    // Click picker trigger -> opens product picker modal and loads products
    const openPickerBtn = document.querySelector('button[aria-label="选择商品"]');
    assert.ok(openPickerBtn, 'renders product picker modal trigger');
    openPickerBtn.click();
    await new Promise(r => setTimeout(r, 80));

    assert.ok(document.querySelector('[data-oyiso-ppc-modal="1"]'), 'opens spacious product picker modal');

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

    // Close modal via 完成 button
    const doneBtn = document.querySelector('.oyiso-ppc-modal-done-btn');
    assert.ok(doneBtn, 'modal footer exposes 完成 button');
    doneBtn.click();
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

test('Post Product Cards picker modal paginates via scroll, filters by stock, toggles selection, caches reopened query, and avoids empty-state flash', async t => {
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

    const fetchRequests = [];
    let releaseFirstFetch = null;
    window.fetch = async url => {
        const parsed = new URL(String(url));
        const page = Number(parsed.searchParams.get('page') || '1');
        const q = parsed.searchParams.get('q') || '';
        const stock = parsed.searchParams.get('stock') || '';
        fetchRequests.push({ page, q, stock });
        if (fetchRequests.length === 1) {
            await new Promise(resolve => { releaseFirstFetch = resolve; });
        }
        if (stock === 'instock') {
            return {
                ok: true,
                async json() {
                    return {
                        success: true,
                        data: {
                            page: 1,
                            perPage: 20,
                            total: 2,
                            totalPages: 1,
                            hasMore: false,
                            products: [
                                { id: 101, type: 'simple', title: 'Gum Alpha', sku: 'GUM-A', priceText: '4,99 zł', inStock: true, stockStatus: 'instock', categories: ['Chewing Gum'], thumb: '', permalink: '', variationCount: 0, variations: [] },
                                { id: 102, type: 'simple', title: 'Gum Beta', sku: 'GUM-B', priceText: '4,99 zł', inStock: true, stockStatus: 'instock', categories: ['Chewing Gum'], thumb: '', permalink: '', variationCount: 0, variations: [] },
                            ],
                        },
                    };
                },
            };
        }
        if (q === '' && page === 1) {
            return {
                ok: true,
                async json() {
                    return {
                        success: true,
                        data: {
                            page: 1,
                            perPage: 2,
                            total: 3,
                            totalPages: 2,
                            hasMore: true,
                            products: [
                                { id: 101, type: 'simple', title: 'Gum Alpha', sku: 'GUM-A', priceText: '4,99 zł', inStock: true, stockStatus: 'instock', categories: ['Chewing Gum'], thumb: '', permalink: '', variationCount: 0, variations: [] },
                                { id: 102, type: 'simple', title: 'Gum Beta', sku: 'GUM-B', priceText: '4,99 zł', inStock: true, stockStatus: 'instock', categories: ['Chewing Gum'], thumb: '', permalink: '', variationCount: 0, variations: [] },
                            ],
                        },
                    };
                },
            };
        }
        return {
            ok: true,
            async json() {
                return {
                    success: true,
                    data: {
                        page: 2,
                        perPage: 2,
                        total: 3,
                        totalPages: 2,
                        hasMore: false,
                        products: [
                            // Intentional overlap id 102 must deduplicate cleanly
                            { id: 102, type: 'simple', title: 'Gum Beta', sku: 'GUM-B', priceText: '4,99 zł', inStock: true, stockStatus: 'instock', categories: ['Chewing Gum'], thumb: '', permalink: '', variationCount: 0, variations: [] },
                            { id: 103, type: 'variable', title: 'Airmez Lux 60K', sku: 'AIR-60', priceText: '89,00 zł', inStock: false, stockStatus: 'outofstock', categories: ['Vapes'], thumb: '', permalink: '', variationCount: 1, variations: [{ id: 1031, label: 'Mint', sku: 'AIR-60-M', priceText: '89,00 zł', inStock: false, stockStatus: 'outofstock', thumb: '' }] },
                        ],
                    },
                };
            },
        };
    };

    window.oyisoPostProductCards = {
        ajaxUrl: 'http://vape.local/wp-admin/admin-ajax.php',
        searchAction: 'oyiso_post_product_cards_search',
        searchNonce: 'nonce-456',
        maxItems: 12,
        placement: 'default',
        sectionTitle: '',
        globalPlacement: 'smart_inline',
        globalPlacementLabel: '智能穿插',
        items: [],
        categories: [{ id: 189, name: 'Chewing Gum', count: 2, depth: 0 }],
        brands: [{ id: 160, name: 'HIFANCY', count: 1 }],
        shortcode: '[oyiso_product_cards]',
        settingsUrl: '',
    };

    for (const src of reactScripts) window.eval(src);
    window.eval(metaboxBundle);
    await new Promise(r => setTimeout(r, 40));

    // Open picker modal: immediately shows loading state (never flashes 未找到匹配的商品 before response)
    const openPickerBtn = document.querySelector('button[aria-label="选择商品"]');
    openPickerBtn.click();
    await new Promise(r => setTimeout(r, 10));
    const emptyBox = document.querySelector('.oyiso-ppc-mb-dropdown-empty');
    assert.ok(emptyBox && emptyBox.textContent.includes('正在搜索商品'), 'shows loading text immediately on first open without flashing empty state');

    // Release page 1 fetch
    releaseFirstFetch();
    await new Promise(r => setTimeout(r, 50));
    assert.equal(document.querySelectorAll('.oyiso-ppc-mb-result-row').length, 2, 'renders page 1 results');
    const loadMoreBtn = document.querySelector('.oyiso-ppc-mb-load-more');
    assert.ok(loadMoreBtn && loadMoreBtn.textContent.includes('2 / 3'), 'displays load-more button with progress count');

    // Scroll to bottom -> automatically loads page 2 and deduplicates overlapping IDs
    const viewport = document.querySelector('.oyiso-ppc-mb-results-viewport');
    Object.defineProperty(viewport, 'clientHeight', { value: 320, configurable: true });
    Object.defineProperty(viewport, 'scrollHeight', { value: 600, configurable: true });
    viewport.scrollTop = 260;
    viewport.dispatchEvent(new Event('scroll'));
    await new Promise(r => setTimeout(r, 60));

    assert.equal(fetchRequests.length, 2, 'scroll near bottom triggers page 2 request');
    assert.equal(fetchRequests[1].page, 2);
    const titles = Array.from(document.querySelectorAll('.oyiso-ppc-mb-result-title')).map(el => el.textContent);
    assert.deepEqual(titles, ['Gum Alpha', 'Gum Beta', 'Airmez Lux 60K'], 'appends page 2 and deduplicates overlapping items');
    const stockBadges = Array.from(document.querySelectorAll('.oyiso-ppc-mb-result-row .oyiso-ppc-mb-stock')).map(el => ({
        text: el.textContent,
        inStock: el.classList.contains('is-in'),
        outOfStock: el.classList.contains('is-out'),
    }));
    assert.deepEqual(stockBadges, [
        { text: '有货', inStock: true, outOfStock: false },
        { text: '有货', inStock: true, outOfStock: false },
        { text: '缺货', inStock: false, outOfStock: true },
    ], 'renders stock status badges for both in-stock and out-of-stock products');
    assert.equal(document.querySelector('.oyiso-ppc-mb-load-more'), null, 'removes load-more button after last page');
    assert.ok(document.querySelector('.oyiso-ppc-mb-results-status')?.textContent.includes('已显示全部 3 个商品'), 'shows total end-of-list status');

    // Toggle-add then toggle-remove directly inside modal
    const firstRowBtn = document.querySelector('.oyiso-ppc-mb-result-row .oyiso-ppc-mb-mini-btn');
    firstRowBtn.click();
    await new Promise(r => setTimeout(r, 30));
    assert.ok(firstRowBtn.classList.contains('is-added'), 'clicking 添加 marks item as selected');
    firstRowBtn.click();
    await new Promise(r => setTimeout(r, 30));
    assert.equal(firstRowBtn.classList.contains('is-added'), false, 'clicking 已选 toggles selection off cleanly');

    // Closing and reopening modal with unchanged filters reuses loaded list without redundant fetch
    document.querySelector('.oyiso-ppc-modal-done-btn').click();
    await new Promise(r => setTimeout(r, 40));
    assert.equal(document.querySelector('[data-oyiso-ppc-modal="1"]'), null);
    openPickerBtn.click();
    await new Promise(r => setTimeout(r, 80));
    assert.equal(fetchRequests.length, 2, 'reopening modal with unchanged filters does not reset or re-fetch list');
    assert.equal(document.querySelectorAll('.oyiso-ppc-mb-result-row').length, 3, 'reopened modal preserves all loaded pages');

    // Stock segmented filter ("仅有货") triggers immediate filtered request & shows 重置 button
    const inStockSegBtn = Array.from(document.querySelectorAll('.oyiso-ppc-modal-seg-btn')).find(b => b.textContent.trim() === '仅有货');
    assert.ok(inStockSegBtn, 'renders 仅有货 stock filter button');
    inStockSegBtn.click();
    await new Promise(r => setTimeout(r, 60));
    assert.equal(fetchRequests.length, 3);
    assert.equal(fetchRequests[2].stock, 'instock');
    assert.equal(document.querySelectorAll('.oyiso-ppc-mb-result-row').length, 2);
    assert.ok(document.querySelector('.oyiso-ppc-modal-reset-btn'), 'shows 重置 button when filter is active');
});
