/**
 * Pure export / import serialization and parsing helpers for Product Table.
 * Supports RFC-4180 CSV (with spreadsheet formula-injection neutralization),
 * Markdown tables, and full-fidelity Oyiso JSON (`oyiso-wc-products/v1`).
 */

export function escapeMarkdownCell(text) {
    return String(text ?? '')
        .replace(/\|/g, '\\|')
        .replace(/\r?\n/g, '<br>');
}

export function escapeCsvCell(text) {
    const value = String(text ?? '');
    if (/^[\s\u0000-\u001f]*[=+\-@＝＋－＠]/.test(value)) {
        return '"\t' + value.replace(/"/g, '""') + '"';
    }
    if (/[",\r\n\t]/.test(value)) {
        return '"' + value.replace(/"/g, '""') + '"';
    }
    return value;
}

export function buildMarkdownTable(columns, rows) {
    const lines = [
        '| ' + columns.map(col => escapeMarkdownCell(col.label)).join(' | ') + ' |',
        '| ' + columns.map(() => '---').join(' | ') + ' |',
    ];
    rows.forEach(row => {
        lines.push(
            '| '
            + columns.map(col => escapeMarkdownCell(row.export_markdown?.[col.key] ?? '')).join(' | ')
            + ' |'
        );
    });
    return lines.join('\n');
}

export function buildVariationsMarkdownTable(productName, variations) {
    const headers = ['变体 ID', '变体属性', 'SKU', '常规价', '销售价', '库存状态'];
    const lines = [
        ...(productName ? [`### ${productName}`, ''] : []),
        '| ' + headers.join(' | ') + ' |',
        '| ' + headers.map(() => '---').join(' | ') + ' |',
    ];
    (variations || []).forEach(v => {
        const attrText = Array.isArray(v.attributes) && v.attributes.length > 0
            ? v.attributes.map(a => (a.label ? `${a.label}: ${a.value}` : a.value)).join(' / ')
            : (v.label || '');
        const stockText = v.manage_stock && v.stock_quantity != null
            ? `${v.stock_status || ''} (${v.stock_quantity})`
            : (v.stock_status || '');
        const cells = [
            `#${v.id}`,
            attrText,
            v.sku || v.inherited_sku || '-',
            v.regular_price || '-',
            v.sale_price || '-',
            stockText || '-',
        ];
        lines.push('| ' + cells.map(escapeMarkdownCell).join(' | ') + ' |');
    });
    return lines.join('\n');
}

export function buildCsvTable(columns, rows) {
    const lines = [
        columns.map(col => escapeCsvCell(col.label)).join(','),
    ];
    rows.forEach(row => {
        lines.push(
            columns.map(col => escapeCsvCell(row.export_csv?.[col.key] ?? '')).join(',')
        );
    });
    return lines.join('\r\n');
}

export function formatDownloadTimestamp(date = new Date()) {
    const pad = n => String(n).padStart(2, '0');
    return `${date.getFullYear()}${pad(date.getMonth() + 1)}${pad(date.getDate())}-${pad(date.getHours())}${pad(date.getMinutes())}`;
}

export function triggerFileDownload(filename, content, mimeType) {
    const blob = new Blob([content], { type: mimeType });
    const url = window.URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = filename;
    link.style.display = 'none';
    document.body.appendChild(link);
    link.click();
    window.setTimeout(() => {
        window.URL.revokeObjectURL(url);
        if (link.parentNode) link.parentNode.removeChild(link);
    }, 80);
}

export async function copyToClipboard(text) {
    if (navigator.clipboard && window.isSecureContext) {
        try {
            await navigator.clipboard.writeText(text);
            return true;
        } catch {
            // Fall through to execCommand fallback
        }
    }
    const textarea = document.createElement('textarea');
    textarea.value = text;
    textarea.setAttribute('readonly', 'readonly');
    textarea.style.position = 'fixed';
    textarea.style.top = '-9999px';
    textarea.style.left = '-9999px';
    document.body.appendChild(textarea);
    textarea.focus();
    textarea.select();
    let ok = false;
    try {
        ok = document.execCommand('copy');
    } catch {
        ok = false;
    }
    document.body.removeChild(textarea);
    return ok;
}

/**
 * RFC-4180 compliant CSV parser (handles UTF-8 BOM, quoted multiline cells, escaped `""`, CRLF/LF).
 */
export function parseCsvText(rawText) {
    const input = String(rawText ?? '').replace(/^\uFEFF/, '');
    const rows = [];
    let row = [];
    let cell = '';
    let inQuotes = false;

    for (let i = 0; i < input.length; i += 1) {
        const ch = input[i];
        if (inQuotes) {
            if (ch === '"') {
                if (input[i + 1] === '"') {
                    cell += '"';
                    i += 1;
                } else {
                    inQuotes = false;
                }
            } else {
                cell += ch;
            }
        } else if (ch === '"') {
            if (cell === '') {
                inQuotes = true;
            } else {
                cell += ch;
            }
        } else if (ch === ',') {
            row.push(cell);
            cell = '';
        } else if (ch === '\r') {
            if (input[i + 1] === '\n') i += 1;
            row.push(cell);
            rows.push(row);
            row = [];
            cell = '';
        } else if (ch === '\n') {
            row.push(cell);
            rows.push(row);
            row = [];
            cell = '';
        } else {
            cell += ch;
        }
    }

    if (cell !== '' || row.length > 0) {
        row.push(cell);
        rows.push(row);
    }

    return rows.filter(r => r.some(val => String(val || '').trim() !== ''));
}

const CSV_HEADER_MAP = {
    '产品名称': 'name',
    '商品名称': 'name',
    '名称': 'name',
    'name': 'name',
    'title': 'name',
    'product name': 'name',
    '产品封面': 'cover_url',
    '封面': 'cover_url',
    '图片': 'cover_url',
    'cover': 'cover_url',
    'cover_url': 'cover_url',
    'image': 'cover_url',
    'images': 'cover_url',
    '品牌': 'brands',
    'brand': 'brands',
    'brands': 'brands',
    '产品类型': 'type',
    '商品类型': 'type',
    '类型': 'type',
    'type': 'type',
    '常规价': 'regular_price',
    '原价': 'regular_price',
    '价格': 'regular_price',
    'regular_price': 'regular_price',
    'regular price': 'regular_price',
    'price': 'regular_price',
    '销售价': 'sale_price',
    '促销价': 'sale_price',
    '特价': 'sale_price',
    'sale_price': 'sale_price',
    'sale price': 'sale_price',
    '产品规格': 'specs',
    '规格': 'specs',
    '属性': 'specs',
    'specs': 'specs',
    'attributes': 'specs',
    'sku': 'sku',
    '货号': 'sku',
    '产品分类': 'categories',
    '分类': 'categories',
    'categories': 'categories',
    'category': 'categories',
    '产品标签': 'tags',
    '标签': 'tags',
    'tags': 'tags',
    'tag': 'tags',
    '库存状态': 'stock_status',
    '库存': 'stock_status',
    'stock_status': 'stock_status',
    'stock status': 'stock_status',
    '发布状态': 'status',
    '状态': 'status',
    'status': 'status',
    '简介': 'short_description',
    'short_description': 'short_description',
    '描述': 'description',
    'description': 'description',
    '画廊': 'gallery_urls',
    'gallery_urls': 'gallery_urls',
    'gallery': 'gallery_urls',
};

function cleanImportedCell(val) {
    // Strip leading tab inserted by formula-injection protection on export
    return String(val ?? '').replace(/^\t/, '').trim();
}

function splitListField(val) {
    if (Array.isArray(val)) {
        return val.map(v => String(v ?? '').trim()).filter(Boolean);
    }
    const str = cleanImportedCell(val);
    if (!str || str === '-') return [];
    return str.split(/[;；,|]+/).map(s => s.trim()).filter(Boolean);
}

function normalizeType(raw, item) {
    const val = String(raw ?? '').trim().toLowerCase();
    if (val === 'variable' || val === '可变产品' || val === '可变商品') return 'variable';
    if (val === 'grouped' || val === '组合产品' || val === '组合商品') return 'grouped';
    if (val === 'external' || val === '外部产品' || val === '外部商品') return 'external';
    if (Array.isArray(item?.variations) && item.variations.length > 0) return 'variable';
    return 'simple';
}

function normalizeStockKey(raw) {
    const val = String(raw ?? '').trim().toLowerCase();
    if (!val || val === '-') return '';
    if (val === 'instock' || val === 'in stock' || val === '有货') return 'instock';
    if (val === 'outofstock' || val === 'out of stock' || val === '缺货' || val === '无货') return 'outofstock';
    if (val === 'onbackorder' || val === 'on backorder' || val === '预售') return 'onbackorder';
    return '';
}

function extractFirstNumber(raw) {
    const str = cleanImportedCell(raw);
    if (!str || str === '-') return '';
    // Split price ranges (e.g. "$1,299.00 - $1,899.00" or "12,00 zł - 18,00 zł") and take the first amount
    const segment = str.split(/\s*[-–—~]\s*/)[0] || str;
    // Strip thousand-grouping spaces (e.g. "1 299,50 zł" -> "1299,50 zł")
    const compact = segment.replace(/(?<=\d)[\s\u00A0\u202F]+(?=\d{3}(?!\d))/g, '');
    const match = compact.match(/\d[\d.,]*/);
    if (!match) return '';
    const token = match[0].replace(/[.,]+$/, '');
    if (!token) return '';
    const hasComma = token.includes(',');
    const hasDot = token.includes('.');
    let normalized = token;
    if (hasComma && hasDot) {
        if (token.lastIndexOf(',') > token.lastIndexOf('.')) {
            normalized = token.replace(/\./g, '').replace(',', '.');
        } else {
            normalized = token.replace(/,/g, '');
        }
    } else if (hasComma) {
        const commaCount = (token.match(/,/g) || []).length;
        if (commaCount > 1 || /^[1-9]\d{0,2},\d{3}$/.test(token)) {
            normalized = token.replace(/,/g, '');
        } else {
            normalized = token.replace(',', '.');
        }
    } else if (hasDot && (token.match(/\./g) || []).length > 1) {
        normalized = token.replace(/\./g, '');
    }
    return /^\d+(?:\.\d+)?$/.test(normalized) ? normalized : '';
}

function normalizeImportItem(raw, index, sourceFormat) {
    const item = raw && typeof raw === 'object' ? raw : {};
    const name = cleanImportedCell(item.name || item.title || '');
    const sku = cleanImportedCell(item.sku || '');
    const type = normalizeType(item.type, item);
    const hasRegularPrice = Object.prototype.hasOwnProperty.call(item, 'regular_price') && item.regular_price !== undefined;
    const hasSalePrice = Object.prototype.hasOwnProperty.call(item, 'sale_price') && item.sale_price !== undefined;
    const regularPrice = hasRegularPrice ? extractFirstNumber(item.regular_price) : '';
    const salePrice = hasSalePrice ? extractFirstNumber(item.sale_price) : '';
    const stockStatus = normalizeStockKey(item.stock_status);
    const coverUrl = cleanImportedCell(item.cover_url || item.cover || '');
    const galleryUrls = Array.isArray(item.gallery_urls)
        ? item.gallery_urls.map(u => cleanImportedCell(u)).filter(Boolean)
        : splitListField(item.gallery_urls);
    const categories = splitListField(item.categories);
    const tags = splitListField(item.tags);
    const brands = splitListField(item.brands ?? item.brand);
    const attributes = Array.isArray(item.attributes) ? item.attributes : [];
    const variations = Array.isArray(item.variations) ? item.variations : [];
    const specs = typeof item.specs === 'string' ? cleanImportedCell(item.specs) : '';

    let error = '';
    if (!name) {
        error = '缺少商品名称';
    } else if (type !== 'variable' && regularPrice && salePrice && Number(salePrice) >= Number(regularPrice)) {
        error = '销售价需小于常规价';
    }

    const payload = {
        name,
        slug: cleanImportedCell(item.slug || ''),
        type,
        status: cleanImportedCell(item.status || ''),
        sku,
        ...(hasRegularPrice ? { regular_price: regularPrice } : {}),
        ...(hasSalePrice ? { sale_price: salePrice } : {}),
        stock_status: stockStatus,
        manage_stock: item.manage_stock ?? null,
        stock_quantity: item.stock_quantity ?? null,
        short_description: item.short_description ?? undefined,
        description: item.description ?? undefined,
        cover_url: coverUrl,
        gallery_urls: galleryUrls,
        categories,
        tags,
        brands,
        attributes,
        default_attributes: item.default_attributes && typeof item.default_attributes === 'object' ? item.default_attributes : undefined,
        variations,
        specs,
    };

    const specsSummary = attributes.length > 0
        ? attributes.map(a => `${a.label || a.name}: ${(a.options || []).join('、')}`).join('；')
        : specs;

    return {
        uid: `imp-${index + 1}`,
        index: index + 1,
        sourceFormat,
        name,
        sku,
        type,
        typeLabel: type === 'variable' ? '可变产品' : (type === 'grouped' ? '组合产品' : (type === 'external' ? '外部产品' : '简单产品')),
        regularPrice,
        salePrice,
        stockStatus: stockStatus || 'instock',
        coverUrl,
        categories,
        brands,
        variationCount: variations.length,
        specsSummary,
        error,
        payload,
    };
}

/**
 * Parse uploaded JSON or CSV file text into normalized preview items.
 *
 * @returns {{ format: 'json'|'csv', items: Array, error: string }}
 */
export function parseImportContent(filename, text) {
    const ext = String(filename || '').toLowerCase().split('.').pop();
    const trimmed = String(text ?? '').replace(/^\uFEFF/, '').trim();
    if (!trimmed) {
        return { format: ext === 'json' ? 'json' : 'csv', items: [], error: '文件内容为空。' };
    }

    const looksLikeJson = ext === 'json' || trimmed.startsWith('{') || trimmed.startsWith('[');
    if (looksLikeJson) {
        let parsed;
        try {
            parsed = JSON.parse(trimmed);
        } catch {
            return { format: 'json', items: [], error: 'JSON 解析失败，请检查文件语法是否正确。' };
        }
        const list = Array.isArray(parsed)
            ? parsed
            : (Array.isArray(parsed?.products) ? parsed.products : null);
        if (!list) {
            return { format: 'json', items: [], error: 'JSON 中未找到 products 数组。' };
        }
        if (!list.length) {
            return { format: 'json', items: [], error: 'JSON 中没有可导入的商品数据。' };
        }
        return {
            format: 'json',
            items: list.map((entry, idx) => normalizeImportItem(entry, idx, 'json')),
            error: '',
        };
    }

    const matrix = parseCsvText(trimmed);
    if (matrix.length < 2) {
        return { format: 'csv', items: [], error: 'CSV 至少需要包含表头和一行商品数据。' };
    }

    const rawHeaders = matrix[0];
    const mappedHeaders = rawHeaders.map(h => {
        const key = cleanImportedCell(h).toLowerCase();
        return CSV_HEADER_MAP[key] || CSV_HEADER_MAP[cleanImportedCell(h)] || '';
    });

    if (!mappedHeaders.includes('name')) {
        return { format: 'csv', items: [], error: 'CSV 表头缺少「产品名称」或「name」列。' };
    }

    const items = [];
    for (let r = 1; r < matrix.length; r += 1) {
        const cells = matrix[r];
        const obj = {};
        mappedHeaders.forEach((fieldKey, cIdx) => {
            if (!fieldKey) return;
            obj[fieldKey] = cells[cIdx] ?? '';
        });
        items.push(normalizeImportItem(obj, r - 1, 'csv'));
    }

    return { format: 'csv', items, error: '' };
}

/**
 * Match parsed import items against currently loaded site rows to preview create / update / skip / error.
 */
export function matchImportPreviewItems(items, existingRows, conflictMode) {
    const bySku = new Map();
    const byName = new Map();

    (existingRows || []).forEach(row => {
        const sku = String(row.sku || '').trim().toLowerCase();
        const name = String(row.name || '').trim().toLowerCase();
        if (sku && !bySku.has(sku)) bySku.set(sku, row);
        if (name && !byName.has(name)) byName.set(name, row);
    });

    return items.map(item => {
        if (item.error) {
            return { ...item, action: 'error', matchedRow: null, matchBy: '' };
        }

        const skuKey = item.sku.toLowerCase();
        const nameKey = item.name.toLowerCase();
        let matchedRow = null;
        let matchBy = '';

        if (skuKey && bySku.has(skuKey)) {
            matchedRow = bySku.get(skuKey);
            matchBy = 'SKU';
        } else if (nameKey && byName.has(nameKey)) {
            matchedRow = byName.get(nameKey);
            matchBy = '名称';
        }

        let action = 'create';
        if (matchedRow) {
            if (conflictMode === 'update') action = 'update';
            else if (conflictMode === 'skip') action = 'skip';
            else action = 'create';
        }

        return { ...item, action, matchedRow, matchBy };
    });
}

export function buildSampleJsonTemplate() {
    return JSON.stringify({
        schema: 'oyiso-wc-products/v1',
        exported_at: new Date().toISOString(),
        products: [
            {
                name: '示例简单商品',
                type: 'simple',
                status: 'draft',
                sku: 'DEMO-SIMPLE-01',
                regular_price: '29.90',
                sale_price: '24.90',
                stock_status: 'instock',
                short_description: '商品简短介绍示例',
                categories: ['示例分类'],
                tags: ['新品'],
                brands: ['DemoBrand'],
                cover_url: '',
            },
            {
                name: '示例可变商品',
                type: 'variable',
                status: 'draft',
                sku: 'DEMO-VAR-01',
                stock_status: 'instock',
                categories: ['示例分类'],
                brands: ['DemoBrand'],
                attributes: [
                    { name: '口味', label: '口味', options: ['草莓冰', '芒果冰'], visible: true, variation: true, is_taxonomy: false },
                ],
                variations: [
                    { sku: 'DEMO-VAR-01-SB', regular_price: '35.00', sale_price: '29.90', stock_status: 'instock', enabled: true, attributes: { '口味': '草莓冰' } },
                    { sku: 'DEMO-VAR-01-MG', regular_price: '35.00', sale_price: '', stock_status: 'instock', enabled: true, attributes: { '口味': '芒果冰' } },
                ],
            },
        ],
    }, null, 2);
}

export function buildSampleCsvTemplate() {
    const headers = ['产品名称', '产品类型', 'SKU', '常规价', '销售价', '库存状态', '品牌', '产品分类', '产品标签', '产品规格', '产品封面'];
    const sampleRows = [
        ['示例简单商品', '简单产品', 'DEMO-SIMPLE-01', '29.90', '24.90', '有货', 'DemoBrand', '示例分类', '新品', '', ''],
        ['示例可变商品', '可变产品', 'DEMO-VAR-01', '35.00', '29.90', '有货', 'DemoBrand', '示例分类', '热销', '口味: 草莓冰，芒果冰', ''],
    ];
    return [
        headers.map(escapeCsvCell).join(','),
        ...sampleRows.map(r => r.map(escapeCsvCell).join(',')),
    ].join('\r\n');
}
