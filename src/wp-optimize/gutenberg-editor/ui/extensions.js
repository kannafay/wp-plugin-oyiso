import { Extension, Mark, Node, mergeAttributes } from '@tiptap/react';
import { Plugin, PluginKey, TextSelection } from '@tiptap/pm/state';
import { Decoration, DecorationSet } from '@tiptap/pm/view';
import {
    addColumnAfter,
    addColumnBefore,
    addRowAfter,
    addRowBefore,
    deleteColumn,
    deleteRow,
    deleteTable,
    goToNextCell,
    tableEditing,
    toggleHeaderRow,
} from '@tiptap/pm/tables';
import MarkdownIt from 'markdown-it';

const mdParser = new MarkdownIt({
    html: false,
    linkify: true,
    breaks: false,
});

const ALIGN_TO_WP_CLASS = {
    none: 'alignnone',
    left: 'alignleft',
    center: 'aligncenter',
    right: 'alignright',
    full: 'alignfull',
};

function parseImageAlign(el) {
    const dataAlign = el.getAttribute('data-align');
    if (dataAlign && ALIGN_TO_WP_CLASS[dataAlign]) return dataAlign;
    const cls = el.getAttribute('class') || '';
    if (/\baligncenter\b/.test(cls)) return 'center';
    if (/\balignleft\b/.test(cls)) return 'left';
    if (/\balignright\b/.test(cls)) return 'right';
    if (/\b(?:alignfull|alignwide)\b/.test(cls)) return 'full';
    const figure = el.closest?.('figure');
    const figCls = figure?.getAttribute?.('class') || '';
    if (/\baligncenter\b/.test(figCls)) return 'center';
    if (/\balignleft\b/.test(figCls)) return 'left';
    if (/\balignright\b/.test(figCls)) return 'right';
    if (/\b(?:alignfull|alignwide)\b/.test(figCls)) return 'full';
    return 'none';
}

export function sanitizeSafeUrl(raw) {
    const val = String(raw || '').trim();
    if (!val) return '';
    if (/^(?:javascript|vbscript|data:text\/html):/i.test(val)) return '';
    if (/^(?:https?:|mailto:|tel:|\/|#|data:image\/)/i.test(val)) return val;
    return 'https://' + val;
}

export const OyisoImage = Node.create({
    name: 'image',
    group: 'block',
    draggable: true,
    selectable: true,
    atom: true,

    addAttributes() {
        return {
            src: { default: null },
            alt: { default: '' },
            title: { default: null },
            width: { default: null },
            height: { default: null },
            align: {
                default: 'none',
                parseHTML: el => parseImageAlign(el),
                renderHTML: attrs => {
                    const align = ALIGN_TO_WP_CLASS[attrs.align] ? attrs.align : 'none';
                    return {
                        class: ALIGN_TO_WP_CLASS[align],
                        'data-align': align,
                    };
                },
            },
        };
    },

    parseHTML() {
        return [
            {
                tag: 'img[src]',
                getAttrs: el => {
                    const src = el.getAttribute('src');
                    if (!src) return false;
                    return {
                        src,
                        alt: el.getAttribute('alt') || '',
                        title: el.getAttribute('title') || null,
                        width: el.getAttribute('width') || null,
                        height: el.getAttribute('height') || null,
                        align: parseImageAlign(el),
                    };
                },
            },
        ];
    },

    renderHTML({ HTMLAttributes }) {
        return ['img', mergeAttributes(HTMLAttributes)];
    },

    addCommands() {
        return {
            setImage: attrs => ({ commands }) => {
                const safeSrc = sanitizeSafeUrl(attrs?.src);
                if (!safeSrc) return false;
                return commands.insertContent({
                    type: this.name,
                    attrs: {
                        src: safeSrc,
                        alt: String(attrs?.alt || ''),
                        title: attrs?.title ? String(attrs.title) : null,
                        width: attrs?.width ? String(attrs.width) : null,
                        height: attrs?.height ? String(attrs.height) : null,
                        align: ALIGN_TO_WP_CLASS[attrs?.align] ? attrs.align : 'none',
                    },
                });
            },
            updateImageAttrs: attrs => ({ commands }) => commands.updateAttributes(this.name, attrs),
        };
    },
});

export const OyisoTable = Node.create({
    name: 'table',
    group: 'block',
    content: 'tableRow+',
    tableRole: 'table',
    isolating: true,

    parseHTML() {
        return [{ tag: 'table' }];
    },

    renderHTML({ HTMLAttributes }) {
        return ['table', mergeAttributes({ class: 'oyiso-editor-table' }, HTMLAttributes), ['tbody', 0]];
    },

    addProseMirrorPlugins() {
        return [tableEditing()];
    },

    addKeyboardShortcuts() {
        return {
            Tab: () => this.editor.commands.goToNextTableCell(1),
            'Shift-Tab': () => this.editor.commands.goToNextTableCell(-1),
        };
    },

    addCommands() {
        return {
            insertTable: ({ rows = 3, cols = 3, withHeaderRow = true } = {}) => ({ state, dispatch }) => {
                const { schema } = state;
                const tableType = schema.nodes.table;
                const rowType = schema.nodes.tableRow;
                const headerType = schema.nodes.tableHeader;
                const cellType = schema.nodes.tableCell;
                const paraType = schema.nodes.paragraph;
                if (!tableType || !rowType || !cellType || !paraType) return false;

                const safeRows = Math.max(1, Math.min(20, Number(rows) || 3));
                const safeCols = Math.max(1, Math.min(12, Number(cols) || 3));
                const rowNodes = [];
                for (let r = 0; r < safeRows; r++) {
                    const cells = [];
                    const type = withHeaderRow && r === 0 && headerType ? headerType : cellType;
                    for (let c = 0; c < safeCols; c++) {
                        cells.push(type.create(null, paraType.create()));
                    }
                    rowNodes.push(rowType.create(null, cells));
                }
                const tableNode = tableType.create(null, rowNodes);
                if (!dispatch) return true;
                const tr = state.tr.replaceSelectionWith(tableNode).scrollIntoView();
                const insertPos = Math.min(tr.doc.content.size, state.selection.from + 3);
                try {
                    tr.setSelection(TextSelection.near(tr.doc.resolve(insertPos)));
                } catch { /* Keep default selection */ }
                dispatch(tr);
                return true;
            },
            addRowBefore: () => ({ state, dispatch }) => addRowBefore(state, dispatch),
            addRowAfter: () => ({ state, dispatch }) => addRowAfter(state, dispatch),
            deleteRow: () => ({ state, dispatch }) => deleteRow(state, dispatch),
            addColumnBefore: () => ({ state, dispatch }) => addColumnBefore(state, dispatch),
            addColumnAfter: () => ({ state, dispatch }) => addColumnAfter(state, dispatch),
            deleteColumn: () => ({ state, dispatch }) => deleteColumn(state, dispatch),
            toggleHeaderRow: () => ({ state, dispatch }) => toggleHeaderRow(state, dispatch),
            deleteTable: () => ({ state, dispatch }) => deleteTable(state, dispatch),
            goToNextTableCell: direction => ({ state, dispatch }) => goToNextCell(direction)(state, dispatch),
        };
    },
});

export const OyisoTableRow = Node.create({
    name: 'tableRow',
    content: '(tableCell | tableHeader)+',
    tableRole: 'row',

    parseHTML() {
        return [{ tag: 'tr' }];
    },

    renderHTML({ HTMLAttributes }) {
        return ['tr', mergeAttributes(HTMLAttributes), 0];
    },
});

function cellAttrs() {
    return {
        colspan: {
            default: 1,
            parseHTML: el => {
                const n = Number(el.getAttribute('colspan'));
                return Number.isInteger(n) && n > 1 ? n : 1;
            },
            renderHTML: attrs => (attrs.colspan > 1 ? { colspan: attrs.colspan } : {}),
        },
        rowspan: {
            default: 1,
            parseHTML: el => {
                const n = Number(el.getAttribute('rowspan'));
                return Number.isInteger(n) && n > 1 ? n : 1;
            },
            renderHTML: attrs => (attrs.rowspan > 1 ? { rowspan: attrs.rowspan } : {}),
        },
        colwidth: {
            default: null,
            parseHTML: () => null,
            renderHTML: () => ({}),
        },
    };
}

export const OyisoTableHeader = Node.create({
    name: 'tableHeader',
    content: 'block+',
    tableRole: 'header_cell',
    isolating: true,

    addAttributes: cellAttrs,

    parseHTML() {
        return [{ tag: 'th' }];
    },

    renderHTML({ HTMLAttributes }) {
        return ['th', mergeAttributes(HTMLAttributes), 0];
    },
});

export const OyisoTableCell = Node.create({
    name: 'tableCell',
    content: 'block+',
    tableRole: 'cell',
    isolating: true,

    addAttributes: cellAttrs,

    parseHTML() {
        return [{ tag: 'td' }];
    },

    renderHTML({ HTMLAttributes }) {
        return ['td', mergeAttributes(HTMLAttributes), 0];
    },
});

const VALID_ALIGNS = new Set(['left', 'center', 'right', 'justify']);

export const OyisoTextAlign = Extension.create({
    name: 'textAlign',

    addGlobalAttributes() {
        return [
            {
                types: ['heading', 'paragraph'],
                attributes: {
                    textAlign: {
                        default: null,
                        parseHTML: el => {
                            const styleAlign = el.style?.textAlign;
                            if (styleAlign && VALID_ALIGNS.has(styleAlign)) return styleAlign === 'left' ? null : styleAlign;
                            const cls = el.getAttribute('class') || '';
                            const m = cls.match(/\bhas-text-align-(center|right|justify)\b/);
                            return m ? m[1] : null;
                        },
                        renderHTML: attrs => {
                            if (!attrs.textAlign || attrs.textAlign === 'left' || !VALID_ALIGNS.has(attrs.textAlign)) {
                                return {};
                            }
                            return { style: `text-align: ${attrs.textAlign}` };
                        },
                    },
                },
            },
        ];
    },

    addCommands() {
        return {
            setTextAlign: alignment => ({ commands }) => {
                if (!VALID_ALIGNS.has(alignment)) return false;
                const next = alignment === 'left' ? null : alignment;
                return ['heading', 'paragraph'].some(type => commands.updateAttributes(type, { textAlign: next }));
            },
            unsetTextAlign: () => ({ commands }) => {
                return ['heading', 'paragraph'].some(type => commands.resetAttributes(type, 'textAlign'));
            },
        };
    },
});

export const OyisoTextColor = Mark.create({
    name: 'textColor',

    addAttributes() {
        return {
            color: {
                default: null,
                parseHTML: el => el.style?.color || null,
                renderHTML: attrs => (attrs.color ? { style: `color: ${attrs.color}` } : {}),
            },
        };
    },

    parseHTML() {
        return [
            {
                tag: 'span[style]',
                getAttrs: el => (el.style?.color ? { color: el.style.color } : false),
            },
        ];
    },

    renderHTML({ HTMLAttributes }) {
        return ['span', mergeAttributes(HTMLAttributes), 0];
    },

    addCommands() {
        return {
            setTextColor: color => ({ commands }) => commands.setMark(this.name, { color }),
            unsetTextColor: () => ({ commands }) => commands.unsetMark(this.name),
        };
    },
});

export const OyisoHighlight = Mark.create({
    name: 'highlight',

    addAttributes() {
        return {
            color: {
                default: '#fef08a',
                parseHTML: el => el.style?.backgroundColor || '#fef08a',
                renderHTML: attrs => ({
                    style: `background-color: ${attrs.color || '#fef08a'}; border-radius: 3px; padding: 0 2px;`,
                }),
            },
        };
    },

    parseHTML() {
        return [{ tag: 'mark' }];
    },

    renderHTML({ HTMLAttributes }) {
        return ['mark', mergeAttributes(HTMLAttributes), 0];
    },

    addCommands() {
        return {
            setHighlight: color => ({ commands }) => commands.setMark(this.name, { color: color || '#fef08a' }),
            toggleHighlight: color => ({ commands }) => commands.toggleMark(this.name, { color: color || '#fef08a' }),
            unsetHighlight: () => ({ commands }) => commands.unsetMark(this.name),
        };
    },
});

export const OyisoPlaceholder = Extension.create({
    name: 'oyisoPlaceholder',

    addOptions() {
        return {
            emptyDocText: '输入正文内容，或输入 / 快速插入块…',
            emptyNodeText: '输入 / 快速插入块…',
        };
    },

    addProseMirrorPlugins() {
        const { emptyDocText, emptyNodeText } = this.options;
        return [
            new Plugin({
                key: new PluginKey('oyisoPlaceholder'),
                props: {
                    decorations: state => {
                        const { doc, selection } = state;
                        const isEmptyDoc = doc.childCount === 1
                            && doc.firstChild?.isTextblock
                            && doc.firstChild.content.size === 0;
                        const decorations = [];

                        if (isEmptyDoc) {
                            decorations.push(
                                Decoration.node(0, doc.firstChild.nodeSize, {
                                    class: 'is-editor-empty',
                                    'data-placeholder': emptyDocText,
                                })
                            );
                        } else if (selection.empty) {
                            const { $from } = selection;
                            const parent = $from.parent;
                            if (parent.type.name === 'paragraph' && parent.content.size === 0 && $from.depth === 1) {
                                const pos = $from.before();
                                decorations.push(
                                    Decoration.node(pos, pos + parent.nodeSize, {
                                        class: 'is-node-empty',
                                        'data-placeholder': emptyNodeText,
                                    })
                                );
                            }
                        }

                        return DecorationSet.create(doc, decorations);
                    },
                },
            }),
        ];
    },
});

export function looksLikeMarkdown(text) {
    if (typeof text !== 'string') return false;
    const trimmed = text.trim();
    if (trimmed.length < 4) return false;
    const patterns = [
        /^#{1,6}\s+\S/m,
        /^```[\w-]*\n[\s\S]+?\n```/m,
        /^\s*[-*+]\s+\S.*\n\s*[-*+]\s+\S/m,
        /^\s*\d+\.\s+\S.*\n\s*\d+\.\s+\S/m,
        /^>\s+\S/m,
        /\*\*[^*\n]{2,}\*\*/,
        /\[[^\]\n]+\]\(https?:\/\/[^)\s]+\)/,
        /^\|.+\|\s*\n\|[\s:|-]+\|/m,
    ];
    return patterns.some(re => re.test(trimmed));
}

export function renderMarkdownToHtml(text) {
    return mdParser.render(String(text || ''));
}

export const OyisoMarkdownPaste = Extension.create({
    name: 'oyisoMarkdownPaste',

    addProseMirrorPlugins() {
        const editor = this.editor;
        return [
            new Plugin({
                key: new PluginKey('oyisoMarkdownPaste'),
                props: {
                    handlePaste(_view, event) {
                        const dt = event.clipboardData;
                        if (!dt) return false;
                        // Respect rich HTML pastes or image file pastes
                        if (dt.files && dt.files.length > 0) return false;
                        if (dt.getData('text/html')) return false;
                        const plain = dt.getData('text/plain');
                        if (!looksLikeMarkdown(plain)) return false;
                        // Inside code block, paste raw text verbatim
                        if (editor.isActive('codeBlock')) return false;

                        const html = renderMarkdownToHtml(plain);
                        if (!html) return false;
                        event.preventDefault();
                        editor.chain().focus().insertContent(html).run();
                        return true;
                    },
                },
            }),
        ];
    },
});

export function countDocumentStats(text) {
    const clean = String(text || '').trim();
    if (!clean) return { chars: 0, words: 0, minutes: 0 };
    const cjk = (clean.match(/[\u3400-\u9fff\uf900-\ufaff]/g) || []).length;
    const nonCjk = clean.replace(/[\u3400-\u9fff\uf900-\ufaff]/g, ' ').trim();
    const latinWords = nonCjk ? nonCjk.split(/\s+/).filter(Boolean).length : 0;
    const words = cjk + latinWords;
    const chars = clean.replace(/\s+/g, '').length;
    const minutes = words > 0 ? Math.max(1, Math.ceil(words / 260)) : 0;
    return { chars, words, minutes };
}
