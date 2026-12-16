import { useCallback, useEffect, useRef, useState } from '@wordpress/element';
import { Node, NodeViewWrapper, ReactNodeViewRenderer } from '@tiptap/react';
import { Plugin, PluginKey, TextSelection } from '@tiptap/pm/state';
import { Check, Copy, GripVertical, LoaderCircle, Package, RefreshCw, Trash2 } from 'lucide-react';

export const PRODUCT_CARD_SHORTCODE_STANDALONE_RE = /^\[oyiso_product_cards(?:\s+[^\]]*)?\]$/;
const PRODUCT_CARD_SHORTCODE_P_RE = /<p\b[^>]*>\s*(\[oyiso_product_cards(?:\s+[^\]]*)?\])\s*<\/p>/gi;
const PRODUCT_CARD_SHORTCODE_LINE_RE = /(^|\r?\n)[ \t]*(\[oyiso_product_cards(?:\s+[^\]]*)?\])[ \t]*(?=\r?\n|$)/g;
const PRODUCT_CARD_NODE_DIV_RE = /<div\b[^>]*\bdata-oyiso-product-card-shortcode="([^"]+)"[^>]*>(?:[\s\S]*?)<\/div>/gi;

const previewCache = new Map();
const inFlightPreviews = new Map();
const hintCache = new Map();

function escapeHtmlAttr(str) {
    return String(str || '')
        .replace(/&/g, '&amp;')
        .replace(/"/g, '&quot;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;');
}

function unescapeHtmlAttr(str) {
    return String(str || '')
        .replace(/&quot;/g, '"')
        .replace(/&#34;/g, '"')
        .replace(/&#39;/g, "'")
        .replace(/&lt;/g, '<')
        .replace(/&gt;/g, '>')
        .replace(/&amp;/g, '&');
}

/**
 * Convert standalone `[oyiso_product_cards ...]` shortcodes into TipTap-parseable
 * block placeholders while preserving `<pre>` / `<code>` samples verbatim.
 */
export function encodeProductCardShortcodes(html) {
    if (typeof html !== 'string' || !html.includes('[oyiso_product_cards')) {
        return html || '';
    }
    const protectedBlocks = [];
    let masked = html.replace(/<(pre|code)\b[^>]*>[\s\S]*?<\/\1>/gi, match => {
        const idx = protectedBlocks.push(match) - 1;
        return `\u0000OYISO_CODE_${idx}\u0000`;
    });

    masked = masked.replace(
        PRODUCT_CARD_SHORTCODE_P_RE,
        (_, code) => `<div data-oyiso-product-card-shortcode="${escapeHtmlAttr(code.trim())}"></div>`
    );
    masked = masked.replace(
        PRODUCT_CARD_SHORTCODE_LINE_RE,
        (_, lead, code) => `${lead}<div data-oyiso-product-card-shortcode="${escapeHtmlAttr(code.trim())}"></div>`
    );

    return masked.replace(/\u0000OYISO_CODE_(\d+)\u0000/g, (_, idx) => protectedBlocks[Number(idx)] || '');
}

/**
 * Restore TipTap placeholder divs back into clean standalone shortcodes for DB & HTML source.
 */
export function decodeProductCardShortcodes(html) {
    if (typeof html !== 'string' || !html.includes('data-oyiso-product-card-shortcode')) {
        return html || '';
    }
    return html.replace(PRODUCT_CARD_NODE_DIV_RE, (_, encoded) => {
        const raw = unescapeHtmlAttr(encoded).trim();
        return raw ? `<p>${raw}</p>` : '';
    });
}

export function stashProductCardPreviewHint(shortcode, items) {
    const code = String(shortcode || '').trim();
    if (!code || !Array.isArray(items) || items.length === 0) return;
    hintCache.set(code, items);
}

function isDeclarativeShortcode(shortcode) {
    return /\b(?:id|product_id|variation|variation_id|ids)\s*=/i.test(String(shortcode || ''));
}

function summarizeShortcode(shortcode) {
    const raw = String(shortcode || '');
    const idsMatch = raw.match(/\bids\s*=\s*"([^"]+)"/i);
    if (idsMatch) {
        const count = idsMatch[1].split(/[\s,]+/).filter(Boolean).length;
        return `声明式多品卡片（${count} 个商品）`;
    }
    const idMatch = raw.match(/\b(?:id|product_id)\s*=\s*"?(\d+)"?/i);
    const varMatch = raw.match(/\b(?:variation|variation_id)\s*=\s*"?(\d+)"?/i);
    const badgeMatch = raw.match(/\bbadge\s*=\s*"([^"]+)"/i);
    if (idMatch || varMatch) {
        const parts = [];
        if (idMatch) parts.push(`商品 #${idMatch[1]}`);
        if (varMatch && Number(varMatch[1]) > 0) parts.push(`变体 #${varMatch[1]}`);
        if (badgeMatch) parts.push(`角标「${badgeMatch[1]}」`);
        return parts.join(' · ');
    }
    const indexMatch = raw.match(/\bindex\s*=\s*"?(\d+)"?/i);
    if (indexMatch && Number(indexMatch[1]) > 0) {
        return `文章第 ${indexMatch[1]} 个关联商品卡片`;
    }
    return '文章全部关联产品卡片';
}

function readLiveMetaPayload() {
    const el = document.getElementById('oyiso-ppc-payload');
    return el && typeof el.value === 'string' ? el.value : '';
}

async function copyText(text) {
    if (navigator.clipboard?.writeText) {
        try {
            await navigator.clipboard.writeText(text);
            return true;
        } catch { /* fallback below */ }
    }
    const ta = document.createElement('textarea');
    ta.value = text;
    ta.setAttribute('readonly', '');
    ta.style.cssText = 'position:fixed;left:-9999px;top:0;opacity:0;';
    document.body.appendChild(ta);
    ta.select();
    let ok = false;
    try { ok = document.execCommand('copy'); } finally { ta.remove(); }
    return ok;
}

function ProductCardShortcodeView({ node, selected, deleteNode, extension }) {
    const shortcode = String(node.attrs?.shortcode || '[oyiso_product_cards]').trim();
    const extensionRef = useRef(extension);
    extensionRef.current = extension;
    const previewConfig = extension.options?.getPreviewConfig?.() || {};
    const canLivePreview = Boolean(previewConfig.enabled && previewConfig.ajaxUrl && previewConfig.previewAction && previewConfig.previewNonce);
    const declarative = isDeclarativeShortcode(shortcode);
    const [metaVersion, setMetaVersion] = useState(0);
    const [copied, setCopied] = useState(false);
    const [state, setState] = useState(() => {
        const liveMeta = declarative ? '' : readLiveMetaPayload();
        const key = `${shortcode}::${liveMeta}`;
        if (previewCache.has(key)) {
            const cached = previewCache.get(key);
            return { loading: false, html: cached.html, count: cached.count, error: '' };
        }
        return { loading: canLivePreview, html: '', count: 0, error: '' };
    });
    const seqRef = useRef(0);
    const mountedRef = useRef(true);
    const hintItems = hintCache.get(shortcode) || null;

    useEffect(() => {
        mountedRef.current = true;
        return () => {
            mountedRef.current = false;
        };
    }, []);

    const loadPreview = useCallback(async (force = false) => {
        const cfg = extensionRef.current?.options?.getPreviewConfig?.() || {};
        if (!cfg.enabled || !cfg.ajaxUrl || !cfg.previewAction || !cfg.previewNonce) {
            if (mountedRef.current) {
                setState(prev => (prev.loading ? { ...prev, loading: false } : prev));
            }
            return;
        }
        const liveMeta = declarative ? '' : readLiveMetaPayload();
        const cacheKey = `${shortcode}::${liveMeta}`;
        if (!force && previewCache.has(cacheKey)) {
            const cached = previewCache.get(cacheKey);
            if (mountedRef.current) {
                setState({ loading: false, html: cached.html, count: cached.count, error: '' });
            }
            return;
        }

        const seq = ++seqRef.current;
        if (mountedRef.current) {
            setState(prev => ({ ...prev, loading: true, error: '' }));
        }

        const requestKey = `${cacheKey}::${cfg.postId || 0}`;
        let pending = !force ? inFlightPreviews.get(requestKey) : null;
        if (!pending) {
            const form = new FormData();
            form.append('action', cfg.previewAction);
            form.append('nonce', cfg.previewNonce);
            form.append('shortcode', shortcode);
            if (cfg.postId) form.append('post_id', String(cfg.postId));
            if (!declarative && liveMeta) form.append('meta_payload', liveMeta);

            pending = fetch(cfg.ajaxUrl, {
                method: 'POST',
                credentials: 'same-origin',
                body: form,
            })
                .then(async res => {
                    const json = await res.json().catch(() => null);
                    if (res.ok && json?.success && json.data) {
                        const payload = {
                            html: String(json.data.html || ''),
                            count: Number(json.data.count || 0),
                        };
                        previewCache.set(cacheKey, payload);
                        return { ok: true, payload };
                    }
                    return { ok: false, message: json?.data?.message || '预览加载失败' };
                })
                .catch(() => ({ ok: false, message: '预览加载失败' }))
                .finally(() => {
                    if (inFlightPreviews.get(requestKey) === pending) {
                        inFlightPreviews.delete(requestKey);
                    }
                });
            inFlightPreviews.set(requestKey, pending);
        }

        const result = await pending;
        if (!mountedRef.current || seq !== seqRef.current) return;
        if (result.ok) {
            setState({ loading: false, html: result.payload.html, count: result.payload.count, error: '' });
        } else {
            setState({ loading: false, html: '', count: 0, error: result.message });
        }
    }, [declarative, shortcode]);

    useEffect(() => {
        loadPreview(false);
    }, [loadPreview, metaVersion]);

    // Refresh meta-driven shortcodes ([oyiso_product_cards] / index="1") when user edits the Meta Box
    useEffect(() => {
        if (declarative) return undefined;
        let timer = 0;
        const onMetaUpdated = () => {
            if (timer) window.clearTimeout(timer);
            timer = window.setTimeout(() => setMetaVersion(v => v + 1), 160);
        };
        window.addEventListener('oyiso:ppc-meta-updated', onMetaUpdated);
        return () => {
            window.removeEventListener('oyiso:ppc-meta-updated', onMetaUpdated);
            if (timer) window.clearTimeout(timer);
        };
    }, [declarative]);

    const handleCopy = async e => {
        e.preventDefault();
        e.stopPropagation();
        if (await copyText(shortcode)) {
            setCopied(true);
            window.setTimeout(() => setCopied(false), 1500);
        }
    };

    const handleRefresh = e => {
        e.preventDefault();
        e.stopPropagation();
        loadPreview(true);
    };

    const handleDelete = e => {
        e.preventDefault();
        e.stopPropagation();
        deleteNode();
    };

    return (
        <NodeViewWrapper
            className={`oyiso-pe-ppc-node ${selected ? 'is-selected' : ''}`}
            data-oyiso-pe-ppc-node=""
            data-shortcode={shortcode}
            contentEditable={false}
        >
            <div className="oyiso-pe-ppc-bar">
                <span className="oyiso-pe-ppc-drag" data-drag-handle="" title="拖拽调整卡片位置" aria-hidden="true">
                    <GripVertical size={13.5} strokeWidth={2} />
                </span>
                <span className="oyiso-pe-ppc-badge">
                    <Package size={12.5} strokeWidth={2} aria-hidden="true" />
                    <span>产品卡片</span>
                </span>
                <code className="oyiso-pe-ppc-code" title={shortcode}>{shortcode}</code>
                <div className="oyiso-pe-ppc-actions">
                    {canLivePreview ? (
                        <button
                            type="button"
                            className="oyiso-pe-ppc-action"
                            title="刷新卡片预览"
                            aria-label="刷新卡片预览"
                            onMouseDown={e => e.stopPropagation()}
                            onClick={handleRefresh}
                        >
                            <RefreshCw size={12.5} strokeWidth={2} className={state.loading ? 'oyiso-pe-spin' : ''} aria-hidden="true" />
                        </button>
                    ) : null}
                    <button
                        type="button"
                        className={`oyiso-pe-ppc-action ${copied ? 'is-active' : ''}`}
                        title={copied ? '已复制短代码' : '复制短代码'}
                        aria-label="复制短代码"
                        onMouseDown={e => e.stopPropagation()}
                        onClick={handleCopy}
                    >
                        {copied ? <Check size={12.5} strokeWidth={2.2} aria-hidden="true" /> : <Copy size={12.5} strokeWidth={2} aria-hidden="true" />}
                    </button>
                    <button
                        type="button"
                        className="oyiso-pe-ppc-action is-danger"
                        title="从正文移除此卡片"
                        aria-label="移除产品卡片"
                        onMouseDown={e => e.stopPropagation()}
                        onClick={handleDelete}
                    >
                        <Trash2 size={12.5} strokeWidth={2} aria-hidden="true" />
                    </button>
                </div>
            </div>

            {state.html ? (
                <div
                    className="oyiso-pe-ppc-preview"
                    dangerouslySetInnerHTML={{ __html: state.html }}
                />
            ) : state.loading ? (
                <div className="oyiso-pe-ppc-placeholder">
                    {hintItems && hintItems.length > 0 ? (
                        <div className="oyiso-pe-ppc-hint-list">
                            {hintItems.slice(0, 3).map((it, idx) => (
                                <div key={`${it.product_id || 0}-${it.variation_id || 0}-${idx}`} className="oyiso-pe-ppc-hint-item">
                                    {it.thumb ? <img src={it.thumb} alt="" className="oyiso-pe-ppc-hint-thumb" /> : <Package size={15} aria-hidden="true" />}
                                    <span className="oyiso-pe-ppc-hint-title">{it.title || summarizeShortcode(shortcode)}</span>
                                    {it.variationLabel ? <span className="oyiso-pe-ppc-hint-meta">{it.variationLabel}</span> : null}
                                    {it.priceText ? <span className="oyiso-pe-ppc-hint-price">{it.priceText}</span> : null}
                                </div>
                            ))}
                        </div>
                    ) : (
                        <span className="oyiso-pe-ppc-status">
                            <LoaderCircle size={14} className="oyiso-pe-spin" aria-hidden="true" />
                            <span>正在加载产品卡片实时预览…</span>
                        </span>
                    )}
                </div>
            ) : (
                <div className="oyiso-pe-ppc-placeholder">
                    <Package size={15} strokeWidth={1.8} aria-hidden="true" />
                    <span>
                        {state.error
                            ? state.error
                            : canLivePreview
                                ? (declarative ? `未找到匹配商品（${summarizeShortcode(shortcode)}）` : '尚未在「文章产品卡片」面板添加商品，添加后此处将自动显示实时预览。')
                                : `${summarizeShortcode(shortcode)}（前台动态渲染实时价格与模板）`}
                    </span>
                </div>
            )}
        </NodeViewWrapper>
    );
}

export const OyisoProductCardShortcode = Node.create({
    name: 'productCardShortcode',
    group: 'block',
    atom: true,
    draggable: true,
    selectable: true,

    addOptions() {
        return {
            getPreviewConfig: () => ({}),
        };
    },

    addAttributes() {
        return {
            shortcode: {
                default: '[oyiso_product_cards]',
                parseHTML: el => {
                    const attr = el.getAttribute('data-oyiso-product-card-shortcode');
                    if (attr) return attr.trim();
                    const text = (el.textContent || '').trim();
                    return PRODUCT_CARD_SHORTCODE_STANDALONE_RE.test(text) ? text : '[oyiso_product_cards]';
                },
            },
        };
    },

    parseHTML() {
        return [
            {
                tag: 'div[data-oyiso-product-card-shortcode]',
                priority: 70,
            },
            {
                tag: 'p',
                priority: 60,
                getAttrs: el => {
                    if (el.children && el.children.length > 0) return false;
                    const text = (el.textContent || '').trim();
                    if (!PRODUCT_CARD_SHORTCODE_STANDALONE_RE.test(text)) return false;
                    return { shortcode: text };
                },
            },
        ];
    },

    renderHTML({ node }) {
        return [
            'div',
            { 'data-oyiso-product-card-shortcode': String(node.attrs?.shortcode || '[oyiso_product_cards]').trim() },
        ];
    },

    addNodeView() {
        return ReactNodeViewRenderer(ProductCardShortcodeView);
    },

    addCommands() {
        return {
            insertProductCardShortcode: shortcode => ({ state, dispatch }) => {
                const clean = String(shortcode || '').trim();
                if (!PRODUCT_CARD_SHORTCODE_STANDALONE_RE.test(clean)) return false;
                const nodeType = state.schema.nodes[this.name];
                const paraType = state.schema.nodes.paragraph;
                if (!nodeType) return false;
                const node = nodeType.create({ shortcode: clean });
                if (!dispatch) return true;

                const { $from } = state.selection;
                const tr = state.tr;
                let insertPos;
                if (
                    $from.depth === 1
                    && $from.parent.type.name === 'paragraph'
                    && $from.parent.content.size === 0
                ) {
                    const from = $from.before(1);
                    const to = $from.after(1);
                    tr.replaceWith(from, to, node);
                    insertPos = from + node.nodeSize;
                } else if ($from.depth >= 1) {
                    const afterBlock = $from.after(1);
                    tr.insert(afterBlock, node);
                    insertPos = afterBlock + node.nodeSize;
                } else {
                    const endPos = tr.doc.content.size;
                    tr.insert(endPos, node);
                    insertPos = endPos + node.nodeSize;
                }

                if (paraType && insertPos >= tr.doc.content.size) {
                    tr.insert(insertPos, paraType.create());
                }
                try {
                    tr.setSelection(TextSelection.near(tr.doc.resolve(Math.min(insertPos, tr.doc.content.size)), 1));
                } catch { /* keep selection */ }

                dispatch(tr.scrollIntoView());
                return true;
            },
        };
    },

    addProseMirrorPlugins() {
        const editor = this.editor;
        return [
            new Plugin({
                key: new PluginKey('oyisoProductCardShortcodePaste'),
                props: {
                    handlePaste(_view, event) {
                        if (editor.isActive('codeBlock')) return false;
                        const dt = event.clipboardData;
                        if (!dt || (dt.files && dt.files.length > 0)) return false;
                        const plain = (dt.getData('text/plain') || '').trim();
                        if (!PRODUCT_CARD_SHORTCODE_STANDALONE_RE.test(plain)) return false;
                        event.preventDefault();
                        editor.chain().focus().insertProductCardShortcode(plain).run();
                        return true;
                    },
                },
            }),
        ];
    },
});
