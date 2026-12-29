const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { JSDOM } = require('jsdom');

const repo = path.resolve(__dirname, '../..');
const wpRoot = process.env.OYISO_WORDPRESS_ROOT || path.resolve(repo, '../../..');
const bundleCode = fs.readFileSync(path.join(repo, 'src/plugin-extensions/woocommerce-product-table/assets/js/product-table.js'), 'utf8');
const cssCode = fs.readFileSync(path.join(repo, 'src/plugin-extensions/woocommerce-product-table/assets/css/product-table.css'), 'utf8');
const reactScripts = ['vendor/react.min.js', 'vendor/react-dom.min.js', 'vendor/react-jsx-runtime.min.js', 'escape-html.min.js', 'element.min.js']
    .map(file => {
        const source = fs.readFileSync(path.join(wpRoot, 'wp-includes/js/dist', file), 'utf8');
        return file === 'vendor/react-jsx-runtime.min.js' ? source + '\nwindow.ReactJSXRuntime = ReactJSXRuntime;' : source;
    });

async function flush() {
    for (let i = 0; i < 4; i++) await new Promise(resolve => setImmediate(resolve));
    await new Promise(resolve => setTimeout(resolve, 25));
    for (let i = 0; i < 4; i++) await new Promise(resolve => setImmediate(resolve));
}

function makeSamplePayload({ isAdmin = true, accessMode = 'public', accessKey = '' } = {}) {
    return {
        slug: 'catalog',
        fallback_url: 'https://vape.local/?oyiso_wc_product_table=1',
        is_admin: isAdmin,
        summary: {
            site_name: 'Demo Vape Store',
            site_url: 'https://vape.local/',
            page_url: 'https://vape.local/catalog',
            slug: 'catalog',
            access_mode: accessMode,
            generated_at: '2026-12-13 03:30:00',
            generated_short: '12/13',
            product_count: 2,
            total_count: isAdmin ? 3 : 2,
            has_woo: true,
        },
        columns: [
            { key: 'cover', label: '产品封面', locked: false },
            { key: 'name', label: '产品名称', locked: true },
            { key: 'brand', label: '品牌', locked: false },
            { key: 'type', label: '产品类型', locked: false },
            { key: 'regular_price', label: '常规价', locked: false },
            { key: 'sale_price', label: '销售价', locked: false },
            { key: 'specs', label: '产品规格', locked: false },
            { key: 'sku', label: 'SKU', locked: false },
            { key: 'categories', label: '产品分类', locked: false },
            { key: 'stock_status', label: '库存状态', locked: false },
        ],
        status_filters: isAdmin ? { publish: '已发布', draft: '草稿' } : {},
        stock_filters: { instock: '有货', onbackorder: '预售', outofstock: '缺货' },
        rows: [
            {
                product_id: 101,
                name: 'Alpha Pod',
                sort_name: 'Alpha Pod',
                link: 'https://vape.local/product/alpha-pod/',
                edit_url: isAdmin ? 'https://vape.local/wp-admin/post.php?post=101&action=edit' : '',
                cover_url: 'https://vape.local/uploads/alpha.webp',
                cover_thumb_url: 'https://vape.local/uploads/alpha-150x150.webp',
                brand: 'BrandA',
                brands: ['BrandA'],
                type: '简单产品',
                type_key: 'simple',
                regular_price: '29.90 zł',
                regular_price_num: 29.9,
                sale_price: '24.90 zł',
                sale_price_num: 24.9,
                specs_items: [{ label: '尼古丁', value: '2%', raw: '尼古丁: 2%' }],
                sku: 'ALPHA-01',
                categories: 'Pods',
                category_list: ['Pods'],
                tags: '',
                tag_list: [],
                stock_status: '有货',
                stock_status_key: 'instock',
                status_key: 'publish',
                status_label: '已发布',
                variation_count: 0,
                search_text: 'alpha pod branda 简单产品 alpha-01 pods 有货 已发布',
                export_csv: { cover: 'https://vape.local/uploads/alpha.webp', name: 'Alpha Pod', brand: 'BrandA', type: '简单产品', regular_price: '29.90 zł', sale_price: '24.90 zł', specs: '尼古丁: 2%', sku: 'ALPHA-01', categories: 'Pods', stock_status: '有货' },
                export_markdown: { cover: '![](https://vape.local/uploads/alpha.webp)', name: 'Alpha Pod', brand: 'BrandA', type: '简单产品', regular_price: '29.90 zł', sale_price: '24.90 zł', specs: '尼古丁: 2%', sku: 'ALPHA-01', categories: 'Pods', stock_status: '有货' },
            },
            {
                product_id: 102,
                name: 'Beta Dream 45K',
                sort_name: 'Beta Dream 45K',
                link: 'https://vape.local/product/beta-dream/',
                edit_url: isAdmin ? 'https://vape.local/wp-admin/post.php?post=102&action=edit' : '',
                cover_url: '',
                cover_thumb_url: '',
                brand: 'BrandB',
                brands: ['BrandB'],
                type: '可变产品',
                type_key: 'variable',
                regular_price: '12.00 zł - 18.00 zł',
                regular_price_num: 12,
                sale_price: '',
                sale_price_num: null,
                specs_items: [{ label: '口味', value: '草莓，芒果', raw: '口味: 草莓，芒果' }],
                sku: 'BETA-45K',
                categories: 'Disposables',
                category_list: ['Disposables'],
                tags: '',
                tag_list: [],
                stock_status: '缺货',
                stock_status_key: 'outofstock',
                status_key: 'publish',
                status_label: '已发布',
                variation_count: 2,
                search_text: 'beta dream 45k brandb 可变产品 beta-45k disposables 缺货 已发布',
                export_csv: { cover: '', name: '=Beta Dream 45K', brand: 'BrandB', type: '可变产品', regular_price: '12.00 zł - 18.00 zł', sale_price: '', specs: '口味: 草莓，芒果', sku: 'BETA-45K', categories: 'Disposables', stock_status: '缺货' },
                export_markdown: { cover: '', name: 'Beta Dream 45K', brand: 'BrandB', type: '可变产品', regular_price: '12.00 zł - 18.00 zł', sale_price: '', specs: '口味: 草莓，芒果', sku: 'BETA-45K', categories: 'Disposables', stock_status: '缺货' },
            },
            ...(isAdmin ? [{
                product_id: 103,
                name: 'Gamma Draft',
                sort_name: 'Gamma Draft',
                link: 'https://vape.local/?p=103',
                edit_url: 'https://vape.local/wp-admin/post.php?post=103&action=edit',
                cover_url: '',
                cover_thumb_url: '',
                brand: 'BrandA',
                brands: ['BrandA'],
                type: '简单产品',
                type_key: 'simple',
                regular_price: '45.00 zł',
                regular_price_num: 45,
                sale_price: '',
                sale_price_num: null,
                specs_items: [],
                sku: 'GAMMA-03',
                categories: 'Pods',
                category_list: ['Pods'],
                tags: '',
                tag_list: [],
                stock_status: '预售',
                stock_status_key: 'onbackorder',
                status_key: 'draft',
                status_label: '草稿',
                variation_count: 0,
                search_text: 'gamma draft branda 简单产品 gamma-03 pods 预售 草稿',
                export_csv: { cover: '', name: 'Gamma Draft', brand: 'BrandA', type: '简单产品', regular_price: '45.00 zł', sale_price: '', specs: '', sku: 'GAMMA-03', categories: 'Pods', stock_status: '预售' },
                export_markdown: { cover: '', name: 'Gamma Draft', brand: 'BrandA', type: '简单产品', regular_price: '45.00 zł', sale_price: '', specs: '', sku: 'GAMMA-03', categories: 'Pods', stock_status: '预售' },
            }] : []),
        ],
        ajax: {
            url: 'https://vape.local/wp-admin/admin-ajax.php',
            export_json_action: 'oyiso_wc_product_table_export_json',
            variations_action: 'oyiso_wc_product_table_variations',
            export_nonce: 'exp-nonce',
            ...(accessKey ? { access_key: accessKey } : {}),
            ...(isAdmin ? {
                refresh_action: 'oyiso_wc_product_table_rows',
                import_action: 'oyiso_wc_product_table_import_item',
                import_nonce: 'imp-nonce',
            } : {}),
        },
    };
}

function mountApp(t, payload, fetchHandler) {
    const html = `<!doctype html><html><body class="oyiso-wc-product-table-body"><div id="oyiso-product-table-root"></div><script type="application/json" id="oyiso-product-table-data">${JSON.stringify(payload)}</script></body></html>`;
    const dom = new JSDOM(html, { url: 'https://vape.local/catalog', runScripts: 'outside-only' });
    const { window } = dom;
    const errors = [];
    const downloads = [];
    const clipboard = [];
    const fetchCalls = [];
    const channels = [];

    window.addEventListener('error', ev => errors.push(ev.error));
    window.ResizeObserver = class { observe() {} unobserve() {} disconnect() {} };
    window.IntersectionObserver = class { observe() {} unobserve() {} disconnect() {} };
    window.MessageChannel = class {
        constructor() {
            const ch = new globalThis.MessageChannel();
            this.port1 = ch.port1;
            this.port2 = ch.port2;
            this.port1.unref?.();
            this.port2.unref?.();
            channels.push(this);
        }
    };
    window.requestAnimationFrame = cb => window.setTimeout(() => cb(Date.now()), 0);
    window.cancelAnimationFrame = id => window.clearTimeout(id);
    window.matchMedia = () => ({ matches: false, addEventListener() {}, removeEventListener() {} });
    window.isSecureContext = true;
    Object.defineProperty(window.navigator, 'clipboard', {
        value: {
            async writeText(text) { clipboard.push(text); },
        },
        configurable: true,
    });
    window.URL.createObjectURL = blob => {
        downloads.push({ blob });
        return 'blob:mock-' + downloads.length;
    };
    window.URL.revokeObjectURL = () => {};
    window.HTMLAnchorElement.prototype.click = function () {
        if (this.download) {
            const last = downloads[downloads.length - 1];
            if (last) last.filename = this.download;
        }
    };
    window.fetch = async (url, init) => {
        const params = Object.fromEntries(new URLSearchParams(init?.body || ''));
        fetchCalls.push({ url, params });
        if (fetchHandler) return fetchHandler(url, params);
        return { ok: true, async json() { return { success: true, data: {} }; } };
    };

    t.after(() => {
        channels.forEach(ch => { ch.port1.close(); ch.port2.close(); });
        window.close();
        assert.deepEqual(errors, []);
    });

    for (const script of reactScripts) window.eval(script);
    window.eval(bundleCode);

    return { window, doc: window.document, downloads, clipboard, fetchCalls };
}

test('product-table.css uses Oyiso Settings design tokens, neutral backdrop, floating dock, 12px mobile sheet, and zero external Google Fonts', () => {
    assert.doesNotMatch(cssCode, /fonts\.googleapis\.com/i, 'must not import external Google Fonts');
    assert.doesNotMatch(cssCode, /--opt-accent-strong/, 'must not reference undefined --opt-accent-strong variable');
    assert.match(cssCode, /--oyiso-color-primary:\s*var\(--oyiso-custom-primary,\s*#3858e9\);/);
    assert.match(cssCode, /--oyiso-ring:\s*var\(--oyiso-custom-ring,\s*rgba\(56,\s*88,\s*233,\s*0\.22\)\);/);
    assert.match(cssCode, /\.opt-modal-backdrop\s*\{[\s\S]*background:\s*var\(--oyiso-modal-backdrop,\s*rgba\(0,\s*0,\s*0,\s*0\.36\)\);/);
    assert.doesNotMatch(cssCode, /\.opt-modal-backdrop\s*\{[^}]*backdrop-filter/i);
    assert.match(cssCode, /\.opt-selection-dock\s*\{[\s\S]*position:\s*fixed;/, 'selection dock must be position: fixed for zero layout shift');
    assert.match(cssCode, /border-radius:\s*12px\s+12px\s+0\s+0;/);
    assert.match(cssCode, /\.opt-preview-pop\s*\{[\s\S]*padding:\s*6px;[\s\S]*border-radius:\s*10px;/);
    assert.match(cssCode, /body\.oyiso-wc-product-table-body\s*>\s*:not\(#wpadminbar\):not\(#oyiso-product-table-root\)/);
    assert.match(cssCode, /\.opt\s+h1\.opt-header__title\s*\{[\s\S]*font-size:\s*15px;/);
    assert.match(cssCode, /\.opt-card-kv\s*\{[\s\S]*align-items:\s*flex-start;/);
    assert.doesNotMatch(cssCode, /\.opt-table(?:\s*>\s*tbody\s*>\s*tr\s*>\s*|\s+tbody\s+)td\s*\{[^}]*999px/, 'table td must not interpolate 999px inset spread against selected left accent stripe');
    assert.doesNotMatch(cssCode, /\.oyiso-choice-checkbox\s*\{[^}]*999px/, 'checkbox must not interpolate 999px inset spread against focus ring');
    assert.match(cssCode, /\.opt-var-collapse\s*\{[\s\S]*grid-template-rows:\s*0fr;/);
    assert.match(cssCode, /\.opt-card-vars\.is-open\s+\.opt-var-collapse[\s\S]*grid-template-rows:\s*1fr;/);
    assert.match(cssCode, /\.opt-table\s*>\s*tbody\s*>\s*tr\.opt-tree-row\s*>\s*td/);

    const templateCode = fs.readFileSync(path.join(repo, 'src/plugin-extensions/woocommerce-product-table/template.php'), 'utf8');
    assert.match(templateCode, /<meta name="robots" content="noindex, nofollow">/);
    assert.match(templateCode, /商品目录/);
    assert.doesNotMatch(templateCode, /\bwp_head\s*\(/, 'standalone template must not invoke wp_head() to prevent SEO/theme meta pollution');
    assert.doesNotMatch(templateCode, /\bwp_footer\s*\(/, 'standalone template must not invoke wp_footer() to prevent third-party script injection');
});

test('React Product Table supports sorting, filtering, Shift-select, Markdown/CSV/JSON export, and hides admin controls for guests', async t => {
    // 1. Guest view hides admin import button & edit links
    const guestEnv = mountApp(t, makeSamplePayload({ isAdmin: false }));
    await flush();
    assert.equal(guestEnv.doc.querySelector('[data-action="open-import"]'), null, 'guests must not see import button');
    assert.equal(guestEnv.doc.querySelector('.opt-row-edit'), null, 'guests must not see admin edit links');
    assert.equal(guestEnv.doc.querySelectorAll('tbody tr[data-product-row]').length, 2);

    // 2. Admin view with sorting, filtering, Shift-select, and exports
    const env = mountApp(t, makeSamplePayload({ isAdmin: true }), async (_url, params) => {
        if (params.action === 'oyiso_wc_product_table_export_json') {
            return {
                ok: true,
                async json() {
                    return {
                        success: true,
                        data: {
                            schema: 'oyiso-wc-products/v1',
                            products: [{ id: 102, name: 'Beta Dream 45K', type: 'variable', variations: [{ sku: 'B1' }, { sku: 'B2' }] }],
                        },
                    };
                },
            };
        }
        return { ok: true, async json() { return { success: true, data: {} }; } };
    });
    await flush();

    const rowIds = () => [...env.doc.querySelectorAll('tbody tr[data-product-row]')].map(r => r.getAttribute('data-product-row'));
    assert.deepEqual(rowIds(), ['101', '102', '103']);
    assert.ok(env.doc.querySelector('[data-action="open-import"]'), 'admin sees import button');

    // Sort by regular price ascending -> 12 (102), 29.9 (101), 45 (103)
    const priceSortBtn = env.doc.querySelector('th[data-column-key="regular_price"] .opt-th-sort');
    priceSortBtn.click();
    await flush();
    assert.deepEqual(rowIds(), ['102', '101', '103'], 'numeric price ascending sort works');
    priceSortBtn.click();
    await flush();
    assert.deepEqual(rowIds(), ['103', '101', '102'], 'numeric price descending sort works');

    // Search filters rows & reset restores all
    const searchInput = env.doc.querySelector('.opt-search__input');
    Object.getOwnPropertyDescriptor(env.window.HTMLInputElement.prototype, 'value').set.call(searchInput, 'beta');
    searchInput.dispatchEvent(new env.window.Event('input', { bubbles: true }));
    await flush();
    assert.deepEqual(rowIds(), ['102']);
    env.doc.querySelector('.opt-btn-reset').click();
    await flush();
    assert.equal(rowIds().length, 3);

    // Click specs button on row 102 -> opens SpecsModal with discrete chips instead of expanding table row
    const specsTrigger = env.doc.querySelector('tr[data-product-row="102"] [data-action="open-specs"]');
    assert.ok(specsTrigger, 'specs trigger button renders in uniform table cell');
    specsTrigger.click();
    await flush();
    const specsModal = env.doc.querySelector('#oyiso-opt-specs-modal');
    assert.ok(specsModal, 'specs modal opens on click');
    const specChips = [...specsModal.querySelectorAll('.opt-specs-value-chip')].map(el => el.textContent.trim());
    assert.deepEqual(specChips, ['草莓', '芒果'], 'splits multi-value specs into discrete copyable chips');
    specsModal.querySelector('.opt-specs-value-chip').click();
    await flush();
    assert.equal(env.clipboard[0], '草莓', 'clicking a spec chip copies its value');
    specsModal.querySelector('.opt-modal-close').click();
    await flush();

    // Select row 102 -> floating selection dock opens (zero layout shift) and copies/exports selected rows
    const checkZone102 = env.doc.querySelector('tr[data-product-row="102"] .opt-check-zone');
    checkZone102.click();
    await flush();
    const dock = env.doc.querySelector('.opt-selection-dock');
    assert.ok(dock && dock.classList.contains('is-open'), 'floating selection dock opens when rows are checked');
    assert.match(env.doc.querySelector('.opt-selection-count').textContent, /已选 1 \/ 3/);

    env.doc.querySelector('[data-action="copy-markdown"]').click();
    await flush();
    assert.equal(env.clipboard.length, 2);
    assert.match(env.clipboard[1], /Beta Dream 45K/);
    assert.doesNotMatch(env.clipboard[1], /Alpha Pod/);

    // Export CSV via floating selection dock and verify formula-injection neutralization
    const csvBtn = [...env.doc.querySelectorAll('.opt-selection-actions button')].find(b => b.textContent.includes('CSV'));
    csvBtn.click();
    await flush();
    assert.equal(env.downloads.length, 1);
    assert.match(env.downloads[0].filename, /\.csv$/);
    const csvText = await env.downloads[0].blob.text();
    assert.match(csvText, /"\t=Beta Dream 45K"/, 'neutralizes leading = formula in CSV export');

    // Export JSON via floating selection dock -> calls export_json AJAX with selected IDs
    const jsonBtn = [...env.doc.querySelectorAll('.opt-selection-actions button')].find(b => b.textContent.includes('JSON'));
    jsonBtn.click();
    await flush();
    assert.equal(env.fetchCalls.length, 1);
    assert.equal(env.fetchCalls[0].params.action, 'oyiso_wc_product_table_export_json');
    assert.equal(env.fetchCalls[0].params.product_ids, '[102]');
    assert.equal(env.downloads.length, 2);
    assert.match(env.downloads[1].filename, /\.json$/);

    // Escape clears active selection
    env.window.dispatchEvent(new env.window.KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    await flush();
    assert.equal(dock.classList.contains('is-open'), false, 'Escape clears selection dock');
});

test('ImportModal parses JSON & CSV, previews conflicts, runs sequential import with live progress, and refreshes table', async t => {
    const importedPayloads = [];
    const env = mountApp(t, makeSamplePayload({ isAdmin: true }), async (_url, params) => {
        if (params.action === 'oyiso_wc_product_table_import_item') {
            const item = JSON.parse(params.item);
            importedPayloads.push({ item, params });
            if (item.sku === 'ALPHA-01') {
                return { ok: true, async json() { return { success: true, data: { status: 'updated', product_id: 101, message: '已更新 #101' } }; } };
            }
            return { ok: true, async json() { return { success: true, data: { status: 'created', product_id: 205, variation_count: 2, message: '已创建 #205（2 个变体）' } }; } };
        }
        if (params.action === 'oyiso_wc_product_table_rows') {
            const base = makeSamplePayload({ isAdmin: true });
            base.rows.push({
                ...base.rows[0],
                product_id: 205,
                name: 'Delta Cloud',
                sort_name: 'Delta Cloud',
                sku: 'DELTA-01',
                type: '可变产品',
                type_key: 'variable',
                variation_count: 2,
                search_text: 'delta cloud delta-01',
            });
            base.summary.total_count = 4;
            return { ok: true, async json() { return { success: true, data: { summary: base.summary, rows: base.rows } }; } };
        }
        return { ok: true, async json() { return { success: true, data: {} }; } };
    });
    await flush();

    // Open Import Modal
    env.doc.querySelector('[data-action="open-import"]').click();
    await flush();
    const modal = env.doc.querySelector('#oyiso-opt-import-modal');
    assert.ok(modal, 'import modal opens');

    // Upload JSON with 1 new variable product, 1 existing SKU match, and 1 invalid row missing name
    const fileInput = modal.querySelector('input[type="file"]');
    const jsonPayload = JSON.stringify({
        schema: 'oyiso-wc-products/v1',
        products: [
            { name: 'Alpha Pod', type: 'simple', sku: 'ALPHA-01', regular_price: '32.00' },
            {
                name: 'Delta Cloud',
                type: 'variable',
                sku: 'DELTA-01',
                attributes: [{ name: '口味', label: '口味', options: ['草莓', '芒果'], variation: true }],
                variations: [
                    { sku: 'DELTA-SB', regular_price: '20', attributes: { '口味': '草莓' } },
                    { sku: 'DELTA-MG', regular_price: '20', attributes: { '口味': '芒果' } },
                ],
            },
            { name: '', type: 'simple', sku: 'BAD-01' },
        ],
    });
    const mockFile = new env.window.File([jsonPayload], 'export.json', { type: 'application/json' });
    Object.defineProperty(fileInput, 'files', { value: [mockFile], configurable: true });
    fileInput.dispatchEvent(new env.window.Event('change', { bubbles: true }));
    await flush();

    const previewRows = modal.querySelectorAll('tbody tr');
    assert.equal(previewRows.length, 3, 'renders 3 parsed preview rows');
    assert.match(previewRows[0].textContent, /更新 #101/);
    assert.match(previewRows[1].textContent, /新增/);
    assert.match(previewRows[1].textContent, /2 个变体/);
    assert.match(previewRows[2].textContent, /缺少商品名称/);

    const startBtn = modal.querySelector('.opt-modal-footer .opt-btn--primary');
    assert.match(startBtn.textContent, /开始导入 \(2\)/);

    // Run sequential import -> 2 import calls + 1 live table refresh
    startBtn.click();
    await flush();
    await flush();
    assert.equal(importedPayloads.length, 2);
    assert.equal(importedPayloads[0].item.sku, 'ALPHA-01');
    assert.equal(importedPayloads[1].item.name, 'Delta Cloud');
    assert.equal(importedPayloads[1].item.variations.length, 2);
    assert.match(modal.querySelector('.opt-banner').textContent, /导入完成：新增 1，更新 1/);

    // Main table automatically refreshed with the new product #205
    assert.equal(env.doc.querySelectorAll('tbody tr[data-product-row]').length, 4, 'main table live-refreshes after import');
    assert.ok(env.doc.querySelector('tr[data-product-row="205"]'));

    // Click 继续导入 and test CSV parsing (including formula-escaped cell & Chinese headers)
    const continueBtn = [...modal.querySelectorAll('.opt-modal-footer button')].find(b => b.textContent.includes('继续导入'));
    continueBtn.click();
    await flush();

    const csvFileInput = modal.querySelector('input[type="file"]');
    const csvText = '\uFEFF产品名称,产品类型,SKU,常规价,产品规格,库存状态\r\n"\t=Csv Pod",可变产品,CSV-01,25.5,"口味: 蓝莓，薄荷",有货\r\n';
    const csvFile = new env.window.File([csvText], 'products.csv', { type: 'text/csv' });
    Object.defineProperty(csvFileInput, 'files', { value: [csvFile], configurable: true });
    csvFileInput.dispatchEvent(new env.window.Event('change', { bubbles: true }));
    await flush();

    const csvRows = modal.querySelectorAll('tbody tr');
    assert.equal(csvRows.length, 1);
    assert.match(csvRows[0].textContent, /=Csv Pod/, 'strips export tab prefix from formula-escaped CSV cell');
    assert.match(csvRows[0].textContent, /可变产品/);
    assert.match(csvRows[0].textContent, /口味: 蓝莓，薄荷/);
});

test('Variable products expand inline variations lazily with caching, search, SKU copy, Markdown copy, and access_key propagation', async t => {
    const sampleVariations = Array.from({ length: 10 }, (_, idx) => ({
        id: 500 + idx,
        label: idx === 0 ? 'Black Dragon Ice' : `Flavor ${idx + 1}`,
        attributes: [{ label: 'Flavors', value: idx === 0 ? 'Black Dragon Ice' : `Flavor ${idx + 1}` }],
        sku: `BD-${String(idx + 1).padStart(2, '0')}`,
        regular_price: '69,00 zł',
        sale_price: idx === 0 ? '59,00 zł' : '',
        stock_status: idx === 1 ? '缺货' : '有货',
        stock_status_key: idx === 1 ? 'outofstock' : 'instock',
        manage_stock: idx === 0,
        stock_quantity: idx === 0 ? 42 : null,
        enabled: idx !== 9,
        cover_url: `https://vape.local/uploads/var-${idx + 1}.webp`,
        cover_thumb_url: `https://vape.local/uploads/var-${idx + 1}-150x150.webp`,
    }));

    const env = mountApp(
        t,
        makeSamplePayload({ isAdmin: false, accessMode: 'token', accessKey: 'secret-token-123' }),
        async (_url, params) => {
            if (params.action === 'oyiso_wc_product_table_variations') {
                return {
                    ok: true,
                    async json() {
                        return { success: true, data: { product_id: 102, variations: sampleVariations } };
                    },
                };
            }
            return { ok: true, async json() { return { success: true, data: {} }; } };
        }
    );
    await flush();

    // Header reflects token access badge
    assert.match(env.doc.querySelector('.opt-header__meta').textContent, /密钥保护/);

    const expandBtn = env.doc.querySelector('tr[data-product-row="102"] [data-action="expand-variations"]');
    assert.ok(expandBtn, 'variable product row renders expand chevron button');
    assert.equal(env.doc.querySelector('tr[data-product-row="101"] [data-action="expand-variations"]'), null, 'simple product does not render expand button');

    // Expand -> fetches variations lazily with access_key
    expandBtn.click();
    await flush();
    assert.equal(env.fetchCalls.length, 1);
    assert.equal(env.fetchCalls[0].params.action, 'oyiso_wc_product_table_variations');
    assert.equal(env.fetchCalls[0].params.product_id, '102');
    assert.equal(env.fetchCalls[0].params.access_key, 'secret-token-123');

    const barRow = env.doc.querySelector('tr[data-variations-panel="102"]');
    assert.ok(barRow && barRow.classList.contains('opt-tree-bar-row'), 'renders inline tree utility bar directly in main tbody');
    assert.equal(env.doc.querySelectorAll('table.opt-table table').length, 0, 'must NOT render nested tables inside main table');
    const varRows = () => [...env.doc.querySelectorAll('tbody tr[data-variation-row][data-parent-product="102"]')];
    assert.equal(varRows().length, 10, 'renders all 10 shared-column tree variation rows');
    assert.equal(varRows()[0].querySelectorAll('td').length, env.doc.querySelector('tr[data-product-row="102"]').querySelectorAll('td').length, 'tree child row shares exact column count with parent row');
    assert.ok(env.doc.querySelector('tr[data-variation-row="509"]').classList.contains('is-disabled'), 'marks disabled variations');
    assert.match(env.doc.querySelector('tr[data-variation-row="500"]').textContent, /有货 · 42/);

    // Click variation SKU button copies SKU
    env.doc.querySelector('tr[data-variation-row="500"] .opt-code-btn').click();
    await flush();
    assert.equal(env.clipboard[0], 'BD-01');

    // Search inside >8 variations filters tree rows
    const varSearch = barRow.querySelector('.opt-var-search-input');
    assert.ok(varSearch, 'renders variation quick search when >8 variations');
    Object.getOwnPropertyDescriptor(env.window.HTMLInputElement.prototype, 'value').set.call(varSearch, 'dragon');
    varSearch.dispatchEvent(new env.window.Event('input', { bubbles: true }));
    await flush();
    assert.equal(varRows().length, 1);

    // Copy variations Markdown copies filtered variations table
    const copyVarMdBtn = [...barRow.querySelectorAll('.opt-tree-bar-end button')].find(b => b.textContent.includes('Markdown'));
    copyVarMdBtn.click();
    await flush();
    assert.match(env.clipboard[1], /Black Dragon Ice/);
    assert.match(env.clipboard[1], /BD-01/);
    assert.doesNotMatch(env.clipboard[1], /Flavor 2/);

    // Collapse and re-expand via the "2 变体" pill -> reuses cache (no duplicate fetch)
    const countBtn = env.doc.querySelector('tr[data-product-row="102"] [data-action="toggle-variations"]');
    countBtn.click();
    await flush();
    assert.equal(varRows().length, 0);
    countBtn.click();
    await flush();
    assert.equal(varRows().length, 10);
    assert.equal(env.fetchCalls.length, 1, 're-expanding reuses cached variations without extra AJAX');

    // Clicking refresh forces a fresh AJAX request
    env.doc.querySelector('tr[data-variations-panel="102"] button[aria-label="刷新变体"]').click();
    await flush();
    assert.equal(env.fetchCalls.length, 2, 'manual refresh button triggers fresh AJAX');
});

test('Pagination stays hidden for <=25 rows and slices large catalogs with page-size switching and cross-page select-all', async t => {
    const smallEnv = mountApp(t, makeSamplePayload({ isAdmin: false }));
    await flush();
    assert.equal(smallEnv.doc.querySelector('[data-pagination]'), null, 'hides pagination chrome for small catalogs');

    const base = makeSamplePayload({ isAdmin: false });
    const templateRow = base.rows[0];
    base.rows = Array.from({ length: 65 }, (_, idx) => {
        const id = 1000 + idx;
        const num = String(idx + 1).padStart(2, '0');
        return {
            ...templateRow,
            product_id: id,
            name: `Catalog Item ${num}`,
            sort_name: `Catalog Item ${num}`,
            sku: `CAT-${num}`,
            search_text: `catalog item ${num} cat-${num}`,
            export_csv: { ...templateRow.export_csv, name: `Catalog Item ${num}` },
            export_markdown: { ...templateRow.export_markdown, name: `Catalog Item ${num}` },
        };
    });
    base.summary.product_count = 65;
    base.summary.total_count = 65;

    const env = mountApp(t, base);
    await flush();

    const nav = env.doc.querySelector('[data-pagination]');
    assert.ok(nav, 'renders pagination bar when >25 items');
    assert.equal(env.doc.querySelectorAll('tbody tr[data-product-row]').length, 50, 'defaults to 50 items per page');
    assert.match(nav.querySelector('.opt-pagination-info').textContent, /第 1-50 项，共 65 项/);

    // Select-all on page 1 selects 50 items and offers cross-page select-all in floating dock
    env.doc.querySelector('thead .opt-check-zone').click();
    await flush();
    assert.match(env.doc.querySelector('.opt-selection-count').textContent, /已选 50 \/ 65/);
    const selectAllBtn = env.doc.querySelector('.opt-dock-link');
    assert.ok(selectAllBtn, 'offers one-click select-all across all pages');
    selectAllBtn.click();
    await flush();
    assert.match(env.doc.querySelector('.opt-selection-count').textContent, /已选 65 \/ 65/);

    // Go to page 2 -> renders remaining 15 rows
    nav.querySelector('button[aria-label="下一页"]').click();
    await flush();
    assert.equal(env.doc.querySelectorAll('tbody tr[data-product-row]').length, 15);
    assert.match(nav.querySelector('.opt-pagination-info').textContent, /第 51-65 项，共 65 项/);

    // Search resets back to page 1 cleanly
    const searchInput = env.doc.querySelector('.opt-search__input');
    Object.getOwnPropertyDescriptor(env.window.HTMLInputElement.prototype, 'value').set.call(searchInput, 'item 01');
    searchInput.dispatchEvent(new env.window.Event('input', { bubbles: true }));
    await flush();
    assert.equal(env.doc.querySelectorAll('tbody tr[data-product-row]').length, 1);
    assert.equal(env.doc.querySelector('[data-pagination]'), null, 'hides pagination when filtered count <=25');
});

test('CSV import preserves thousand-separator prices and does not overwrite omitted stock_status to instock', async t => {
    const importedPayloads = [];
    const env = mountApp(
        t,
        makeSamplePayload({ isAdmin: true }),
        async (_url, params) => {
            if (params.action === 'oyiso_wc_product_table_import_item') {
                importedPayloads.push(JSON.parse(params.item));
                return {
                    ok: true,
                    async json() {
                        return { success: true, data: { action: 'updated', product_id: 101, name: 'Test', warnings: [] } };
                    },
                };
            }
            return { ok: true, async json() { return { success: true, data: { rows: [], summary: makeSamplePayload().summary } }; } };
        }
    );
    await flush();

    // Open import modal and upload CSV file
    env.doc.querySelector('[data-action="open-import"]').click();
    await flush();
    const modal = env.doc.querySelector('#oyiso-opt-import-modal');
    assert.ok(modal, 'import modal opens');

    const csv = [
        '产品名称,SKU,常规价,销售价',
        '"Luxury Mod US",LUX-US,"$1,299.00","$1,099.50"',
        '"Luxury Mod EU",LUX-EU,"1.299,50 €","999,00 €"',
        '"Polish Pack",PL-01,"1 299,00 zł","69,00 zł"',
    ].join('\r\n');

    const fileInput = modal.querySelector('input[type="file"]');
    const csvFile = new env.window.File([csv], 'prices.csv', { type: 'text/csv' });
    Object.defineProperty(fileInput, 'files', { value: [csvFile], configurable: true });
    fileInput.dispatchEvent(new env.window.Event('change', { bubbles: true }));
    await flush();

    const startBtn = modal.querySelector('.opt-modal-footer .opt-btn--primary');
    assert.ok(startBtn && !startBtn.disabled, 'parsed CSV rows should be ready to import');
    startBtn.click();
    await flush();
    await flush();
    await flush();

    assert.equal(importedPayloads.length, 3);
    assert.equal(importedPayloads[0].regular_price, '1299.00');
    assert.equal(importedPayloads[0].sale_price, '1099.50');
    assert.equal(importedPayloads[0].stock_status, '', 'omitted stock_status must stay empty rather than defaulting to instock');
    assert.equal(importedPayloads[1].regular_price, '1299.50');
    assert.equal(importedPayloads[1].sale_price, '999.00');
    assert.equal(importedPayloads[2].regular_price, '1299.00');
    assert.equal(importedPayloads[2].sale_price, '69.00');
});

test('CSV import omitting price columns does not emit empty regular_price or sale_price keys', async t => {
    const importedPayloads = [];
    const env = mountApp(
        t,
        makeSamplePayload({ isAdmin: true }),
        async (_url, params) => {
            if (params.action === 'oyiso_wc_product_table_import_item') {
                importedPayloads.push(JSON.parse(params.item));
                return { ok: true, async json() { return { success: true, data: { action: 'updated', product_id: 101, name: 'Alpha Pod', warnings: [] } }; } };
            }
            return { ok: true, async json() { return { success: true, data: { rows: [], summary: makeSamplePayload().summary } }; } };
        }
    );
    await flush();

    env.doc.querySelector('[data-action="open-import"]').click();
    await flush();
    const modal = env.doc.querySelector('#oyiso-opt-import-modal');
    const csv = ['产品名称,SKU,库存状态', '"Alpha Pod",ALPHA-01,有货'].join('\r\n');
    const fileInput = modal.querySelector('input[type="file"]');
    const csvFile = new env.window.File([csv], 'stock-only.csv', { type: 'text/csv' });
    Object.defineProperty(fileInput, 'files', { value: [csvFile], configurable: true });
    fileInput.dispatchEvent(new env.window.Event('change', { bubbles: true }));
    await flush();

    modal.querySelector('.opt-modal-footer .opt-btn--primary').click();
    await flush();
    await flush();

    assert.equal(importedPayloads.length, 1);
    assert.equal(Object.prototype.hasOwnProperty.call(importedPayloads[0], 'regular_price'), false, 'omitted regular_price column must not be sent');
    assert.equal(Object.prototype.hasOwnProperty.call(importedPayloads[0], 'sale_price'), false, 'omitted sale_price column must not be sent');
});
