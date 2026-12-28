import { createRoot, useCallback, useEffect, useMemo, useRef, useState } from '@wordpress/element';
import { Menu } from '@base-ui/react/menu';
import { Popover } from '@base-ui/react/popover';
import { TextSelection } from '@tiptap/pm/state';
import { EditorContent, useEditor } from '@tiptap/react';
import StarterKit from '@tiptap/starter-kit';
import {
    AlignCenter,
    AlignLeft,
    AlignRight,
    ArrowLeftRight,
    Bold,
    Code,
    Code2,
    Columns3,
    ExternalLink,
    Heading1,
    Heading2,
    Heading3,
    Highlighter,
    Image as ImageIcon,
    Italic,
    Link2,
    List,
    ListOrdered,
    ListTree,
    LoaderCircle,
    Maximize2,
    Minimize2,
    Minus,
    Package,
    Palette,
    Plus,
    Quote,
    Redo2,
    Rows3,
    Strikethrough,
    Table as TableIcon,
    TableCellsMerge,
    TableCellsSplit,
    Trash2,
    TriangleAlert,
    Underline,
    Undo2,
    Unlink,
    X,
} from 'lucide-react';
import {
    SettingsButton,
    SettingsInput,
    SettingsSegmentedControl,
    SettingsSelect,
    SettingsTooltip,
    SettingsTooltipProvider,
} from '../../../admin/ui/form-controls';
import { OverlayScrollBox } from '../../../admin/ui/scrollbar';
import {
    OyisoHighlight,
    OyisoImage,
    OyisoMarkdownPaste,
    OyisoPlaceholder,
    OyisoTable,
    OyisoTableCell,
    OyisoTableHeader,
    OyisoTableRow,
    OyisoTextAlign,
    OyisoTextColor,
    countDocumentStats,
    hasTableHeaderRow,
    isCellSelection,
    sanitizeSafeUrl,
} from './extensions';
import {
    OyisoProductCardShortcode,
    buildDeclarativeItemShortcode,
    decodeProductCardShortcodes,
    encodeProductCardShortcodes,
    stashProductCardPreviewHint,
} from './product-card-node';

const BLOCK_TYPE_ITEMS = [
    { value: 'p', label: '正文' },
    { value: 'h1', label: '标题 1' },
    { value: 'h2', label: '标题 2' },
    { value: 'h3', label: '标题 3' },
    { value: 'h4', label: '标题 4' },
];

const TEXT_COLORS = [
    { color: '', label: '默认颜色' },
    { color: '#141926', label: '墨黑' },
    { color: '#4c576e', label: '石板灰' },
    { color: '#3858e9', label: '钴蓝' },
    { color: '#0f766e', label: '深青' },
    { color: '#059669', label: '翠绿' },
    { color: '#b45309', label: '琥珀' },
    { color: '#dc2626', label: '绯红' },
];

const HIGHLIGHT_COLORS = [
    { color: '', label: '清除高亮' },
    { color: '#fef08a', label: '柠檬黄' },
    { color: '#bbf7d0', label: '薄荷绿' },
    { color: '#bfdbfe', label: '浅晴蓝' },
    { color: '#fecdd3', label: '樱花粉' },
    { color: '#e9d5ff', label: '淡紫' },
];

const CODE_LANGUAGES = [
    { value: 'plain', label: '纯文本' },
    { value: 'html', label: 'HTML' },
    { value: 'css', label: 'CSS' },
    { value: 'javascript', label: 'JavaScript' },
    { value: 'typescript', label: 'TypeScript' },
    { value: 'php', label: 'PHP' },
    { value: 'json', label: 'JSON' },
    { value: 'bash', label: 'Bash' },
    { value: 'sql', label: 'SQL' },
    { value: 'python', label: 'Python' },
];

function normalizeEditorHtml(html) {
    if (typeof html !== 'string') return '';
    const trimmed = html.trim();
    if (!trimmed || trimmed === '<p></p>' || trimmed === '<p><br></p>') return '';
    return trimmed;
}

function serializeEditorHtml(html) {
    return normalizeEditorHtml(decodeProductCardShortcodes(html));
}

function getSlashContext(editor) {
    if (!editor || editor.isDestroyed || editor.isActive('codeBlock')) return null;
    const { selection } = editor.state;
    if (!selection.empty) return null;
    const { $from } = selection;
    if (!$from.parent.isTextblock) return null;
    const before = $from.parent.textBetween(0, $from.parentOffset, '\uFFFC', '\uFFFC');
    const match = before.match(/(?:^|\s)\/([^\s/]{0,20})$/);
    if (!match) return null;
    const query = match[1] || '';
    const slashOffset = match[0].lastIndexOf('/');
    const from = $from.pos - (match[0].length - slashOffset);
    const to = $from.pos;
    return { query, from, to };
}

function extractOutline(editor) {
    if (!editor || editor.isDestroyed) return [];
    const items = [];
    editor.state.doc.descendants((node, pos) => {
        if (node.type.name === 'heading') {
            const text = node.textContent.trim();
            if (text) {
                items.push({ level: node.attrs.level || 2, text, pos });
            }
        }
    });
    return items;
}

function ToolbarButton({ active, disabled, label, onClick, children, danger = false }) {
    return (
        <SettingsTooltip content={label}>
            <button
                type="button"
                className={`oyiso-rich-editor-btn ${danger ? 'oyiso-rich-editor-btn--danger' : ''}`.trim()}
                data-active={active ? 'true' : undefined}
                disabled={disabled}
                aria-label={label}
                aria-pressed={active ? 'true' : 'false'}
                onMouseDown={e => e.preventDefault()}
                onClick={onClick}
            >
                {children}
            </button>
        </SettingsTooltip>
    );
}

const BLOCK_TAG_START_RE = /^<(?:p|h[1-6]|div|ul|ol|li|blockquote|pre|table|hr|figure|figcaption|section|article|aside|header|footer|nav|main|details|address|dl|form|noscript|!--)\b/i;

export function prepareVisualHtml(raw) {
    const normalized = String(raw ?? '').replace(/\r\n?/g, '\n');
    if (!normalized.trim()) {
        return '';
    }
    const preserved = [];
    const withPlaceholders = normalized.replace(
        /<(pre|script|style|table|ul|ol|blockquote)\b[^>]*>[\s\S]*?<\/\1>/gi,
        match => {
            const token = `@@OYISO_PRESERVE_BLOCK_${preserved.length}@@`;
            preserved.push(match);
            return `\n\n${token}\n\n`;
        }
    );
    const chunks = withPlaceholders.split(/\n{2,}/);
    const out = [];
    for (const rawChunk of chunks) {
        const chunk = rawChunk.trim();
        if (!chunk) continue;
        if (/^@@OYISO_PRESERVE_BLOCK_\d+@@$/.test(chunk) || BLOCK_TAG_START_RE.test(chunk)) {
            out.push(chunk);
        } else {
            out.push(`<p>${chunk.replace(/\n/g, '<br>')}</p>`);
        }
    }
    const restored = out.join('\n').replace(
        /@@OYISO_PRESERVE_BLOCK_(\d+)@@/g,
        (_m, idx) => preserved[Number(idx)] ?? ''
    );
    return encodeProductCardShortcodes(restored);
}

export function OyisoPostEditorApp({ textarea, config = {} }) {
    const initialHtml = textarea ? textarea.value : '';
    const [mode, setMode] = useState('visual'); // visual | html
    const [htmlSource, setHtmlSource] = useState(initialHtml);
    const [fullscreen, setFullscreen] = useState(false);
    const [showComplexNotice, setShowComplexNotice] = useState(Boolean(config.hasComplexBlocks));
    const [uploading, setUploading] = useState(false);
    const [uploadError, setUploadError] = useState('');
    const [linkOpen, setLinkOpen] = useState(false);
    const [linkUrl, setLinkUrl] = useState('');
    const [imageUrlOpen, setImageUrlOpen] = useState(false);
    const [imageUrl, setImageUrl] = useState('');
    const [imageAltDraft, setImageAltDraft] = useState('');
    const [colorOpen, setColorOpen] = useState(false);
    const [alignOpen, setAlignOpen] = useState(false);
    const [outlineOpen, setOutlineOpen] = useState(false);
    const [switchOpen, setSwitchOpen] = useState(false);
    const [slashState, setSlashState] = useState(null);
    const [bubbleState, setBubbleState] = useState(null);
    const [, setTick] = useState(0);

    const rootRef = useRef(null);
    const stickyHeadRef = useRef(null);
    const canvasRef = useRef(null);
    const slashViewportRef = useRef(null);
    const blurTimerRef = useRef(null);
    const syncingRef = useRef(false);
    const dirtyRef = useRef(false);
    const htmlEditedRef = useRef(false);
    const lastSyncedRef = useRef(initialHtml);
    const lastPopoverHasLinkRef = useRef(false);
    const modeRef = useRef(mode);
    modeRef.current = mode;
    const htmlSourceRef = useRef(htmlSource);
    htmlSourceRef.current = htmlSource;
    const configRef = useRef(config);
    configRef.current = config;

    const writeToTextarea = useCallback((nextHtml, markDirty = true) => {
        if (!textarea) return;
        if (markDirty) dirtyRef.current = true;
        if (textarea.value === nextHtml) return;
        lastSyncedRef.current = nextHtml;
        syncingRef.current = true;
        try {
            textarea.value = nextHtml;
            textarea.dispatchEvent(new Event('input', { bubbles: true }));
            textarea.dispatchEvent(new Event('change', { bubbles: true }));
        } finally {
            syncingRef.current = false;
        }
    }, [textarea]);

    const editor = useEditor({
        extensions: [
            StarterKit.configure({
                heading: { levels: [1, 2, 3, 4] },
                link: {
                    openOnClick: false,
                    autolink: true,
                    HTMLAttributes: { rel: 'noopener noreferrer' },
                },
            }),
            OyisoImage,
            OyisoTable,
            OyisoTableRow,
            OyisoTableHeader,
            OyisoTableCell,
            OyisoTextAlign,
            OyisoTextColor,
            OyisoHighlight,
            OyisoPlaceholder,
            OyisoMarkdownPaste,
            OyisoProductCardShortcode.configure({
                getPreviewConfig: () => ({
                    enabled: Boolean(configRef.current?.productCards?.enabled),
                    ajaxUrl: configRef.current?.ajaxUrl || '',
                    postId: Number(configRef.current?.postId || 0),
                    previewAction: configRef.current?.productCards?.previewAction || '',
                    previewNonce: configRef.current?.productCards?.previewNonce || '',
                    defaults: configRef.current?.productCards?.defaults || null,
                    templates: configRef.current?.productCards?.templates || null,
                    accentPresets: configRef.current?.productCards?.accentPresets || null,
                }),
            }),
        ],
        content: prepareVisualHtml(initialHtml),
        immediatelyRender: false,
        onUpdate({ editor: ed }) {
            const html = serializeEditorHtml(ed.getHTML());
            setHtmlSource(html);
            writeToTextarea(html, true);
            setTick(t => t + 1);
        },
        onSelectionUpdate({ editor: ed }) {
            if (blurTimerRef.current) {
                window.clearTimeout(blurTimerRef.current);
                blurTimerRef.current = null;
            }
            setTick(t => t + 1);

            if (ed.isActive('image')) {
                setImageAltDraft(ed.getAttributes('image')?.alt || '');
            }

            const slash = getSlashContext(ed);
            if (slash && rootRef.current) {
                try {
                    const coords = ed.view.coordsAtPos(slash.from);
                    const rootRect = rootRef.current.getBoundingClientRect();
                    const headRect = stickyHeadRef.current?.getBoundingClientRect();
                    const headerBottomLocal = headRect ? Math.max(44, headRect.bottom - rootRect.top) : 44;
                    const headerBottomScreen = headRect ? headRect.bottom : rootRect.top + 44;
                    const estimatedMenuH = 314;
                    const spaceBelow = window.innerHeight - coords.bottom - 12;
                    const spaceAbove = coords.top - headerBottomScreen - 12;
                    let top;
                    let maxHeight = 312;
                    if (spaceBelow < 220 && spaceAbove > spaceBelow) {
                        maxHeight = Math.max(150, Math.min(312, Math.floor(spaceAbove)));
                        top = Math.max(headerBottomLocal + 6, coords.top - rootRect.top - Math.min(estimatedMenuH, maxHeight) - 6);
                    } else {
                        maxHeight = Math.max(150, Math.min(312, Math.floor(spaceBelow > 0 ? spaceBelow : 312)));
                        top = Math.max(headerBottomLocal + 6, coords.bottom - rootRect.top + 6);
                    }
                    setSlashState(prev => ({
                        query: slash.query,
                        from: slash.from,
                        to: slash.to,
                        index: prev && prev.query === slash.query ? prev.index : 0,
                        top,
                        maxHeight,
                        left: Math.max(12, Math.min(rootRect.width - 252, coords.left - rootRect.left)),
                    }));
                } catch {
                    setSlashState(null);
                }
            } else {
                setSlashState(null);
            }

            const { selection } = ed.state;
            if (
                selection instanceof TextSelection
                && !selection.empty
                && !isCellSelection(selection)
                && !ed.isActive('image')
                && !ed.isActive('codeBlock')
                && rootRef.current
            ) {
                try {
                    const start = ed.view.coordsAtPos(selection.from);
                    const end = ed.view.coordsAtPos(selection.to);
                    const rootRect = rootRef.current.getBoundingClientRect();
                    const headRect = stickyHeadRef.current?.getBoundingClientRect();
                    const headerBottomLocal = headRect ? Math.max(44, headRect.bottom - rootRect.top) : 44;
                    const center = (start.left + end.right) / 2 - rootRect.left;
                    const aboveTop = start.top - rootRect.top - 46;
                    const top = aboveTop >= headerBottomLocal + 6
                        ? aboveTop
                        : end.bottom - rootRect.top + 8;
                    setBubbleState({
                        top,
                        left: Math.max(132, Math.min(rootRect.width - 132, center)),
                    });
                } catch {
                    setBubbleState(null);
                }
            } else {
                setBubbleState(null);
            }
        },
        onFocus() {
            if (blurTimerRef.current) {
                window.clearTimeout(blurTimerRef.current);
                blurTimerRef.current = null;
            }
        },
        onTransaction() {
            setTick(t => t + 1);
        },
        onBlur() {
            if (blurTimerRef.current) window.clearTimeout(blurTimerRef.current);
            blurTimerRef.current = window.setTimeout(() => {
                blurTimerRef.current = null;
                setBubbleState(null);
                setSlashState(null);
            }, 140);
        },
    });

    // External textarea sync (e.g. AI Assistant oyisoAgentPage.apply())
    useEffect(() => {
        if (!textarea || !editor) return undefined;
        const onExternalSync = () => {
            if (syncingRef.current) return;
            const next = textarea.value || '';
            if (next === lastSyncedRef.current) return;
            lastSyncedRef.current = next;
            dirtyRef.current = true;
            setHtmlSource(next);
            if (!editor.isDestroyed) {
                editor.commands.setContent(prepareVisualHtml(next), { emitUpdate: false });
                setTick(t => t + 1);
            }
        };
        textarea.addEventListener('input', onExternalSync);
        textarea.addEventListener('change', onExternalSync);
        return () => {
            textarea.removeEventListener('input', onExternalSync);
            textarea.removeEventListener('change', onExternalSync);
        };
    }, [textarea, editor]);

    // Flush latest HTML on WordPress #post form submit
    useEffect(() => {
        const form = textarea?.closest?.('form') || document.getElementById('post');
        if (!form) return undefined;
        const onSubmit = () => {
            if (!dirtyRef.current && !htmlEditedRef.current) return;
            const out = modeRef.current === 'html'
                ? htmlSourceRef.current
                : (editor && !editor.isDestroyed ? serializeEditorHtml(editor.getHTML()) : htmlSourceRef.current);
            writeToTextarea(out, false);
        };
        form.addEventListener('submit', onSubmit);
        return () => form.removeEventListener('submit', onSubmit);
    }, [textarea, editor, htmlSource, writeToTextarea]);

    // Fullscreen body class & Escape exit
    useEffect(() => {
        document.body.classList.toggle('oyiso-post-editor-fullscreen-open', fullscreen);
        if (!fullscreen) return undefined;
        const onKey = e => {
            if (
                e.key === 'Escape'
                && !e.defaultPrevented
                && !slashState
                && !linkOpen
                && !imageUrlOpen
                && !colorOpen
                && !alignOpen
                && !outlineOpen
                && !switchOpen
                && !document.querySelector('.oyiso-settings-popup[data-open], [role="dialog"]:not(.oyiso-settings-toast):not([hidden]):not([data-closed]), [role="menu"]:not([hidden]):not([data-closed])')
            ) {
                setFullscreen(false);
            }
        };
        window.addEventListener('keydown', onKey);
        return () => {
            window.removeEventListener('keydown', onKey);
            document.body.classList.remove('oyiso-post-editor-fullscreen-open');
        };
    }, [fullscreen, slashState, linkOpen, imageUrlOpen, colorOpen, alignOpen, outlineOpen, switchOpen]);

    // Public interop API
    useEffect(() => {
        if (!editor) return undefined;
        window.oyisoPostEditorApi = {
            getContent: () => (modeRef.current === 'html' ? htmlSourceRef.current : serializeEditorHtml(editor.getHTML())),
            setContent: html => {
                const safe = String(html ?? '');
                setHtmlSource(safe);
                editor.commands.setContent(prepareVisualHtml(safe), { emitUpdate: false });
                writeToTextarea(safe, true);
            },
            insertProductCardShortcodes: entries => {
                const list = (Array.isArray(entries) ? entries : [])
                    .map(entry => ({
                        shortcode: String(entry?.shortcode || '').trim(),
                        hintItems: Array.isArray(entry?.hintItems) ? entry.hintItems : null,
                    }))
                    .filter(entry => entry.shortcode);
                if (list.length === 0) return false;
                list.forEach(entry => {
                    if (entry.hintItems && entry.hintItems.length > 0) {
                        stashProductCardPreviewHint(entry.shortcode, entry.hintItems);
                    }
                });
                const codes = list.map(entry => entry.shortcode);
                if (modeRef.current === 'html') {
                    const prev = htmlSourceRef.current || '';
                    const chunk = codes.map(code => `<p>${code}</p>`).join('\n');
                    const next = prev ? `${prev}\n${chunk}` : chunk;
                    setHtmlSource(next);
                    writeToTextarea(next, true);
                    return true;
                }
                if (editor.isDestroyed) return false;
                return Boolean(editor.chain().focus().insertProductCardShortcodes(codes).run());
            },
            insertProductCardShortcode: (shortcode, hintItems = null) => {
                const clean = String(shortcode || '').trim();
                if (!clean) return false;
                if (Array.isArray(hintItems) && hintItems.length > 0) {
                    stashProductCardPreviewHint(clean, hintItems);
                }
                if (modeRef.current === 'html') {
                    const prev = htmlSourceRef.current || '';
                    const next = prev ? `${prev}\n<p>${clean}</p>` : `<p>${clean}</p>`;
                    setHtmlSource(next);
                    writeToTextarea(next, true);
                    return true;
                }
                if (editor.isDestroyed) return false;
                return Boolean(editor.chain().focus().insertProductCardShortcode(clean).run());
            },
            getSelectionText: () => {
                const { from, to } = editor.state.selection;
                return from === to ? '' : editor.state.doc.textBetween(from, to, '\n');
            },
            focus: () => editor.commands.focus(),
        };
        return () => {
            delete window.oyisoPostEditorApi;
        };
    }, [editor, writeToTextarea]);

    const openMediaLibrary = useCallback((replaceCurrent = false) => {
        if (!editor || editor.isDestroyed) return;
        if (typeof window.wp?.media === 'function') {
            const frame = window.wp.media({
                title: replaceCurrent ? '替换图片' : '选择或上传图片',
                button: { text: replaceCurrent ? '替换图片' : '插入图片' },
                multiple: false,
                library: { type: 'image' },
            });
            frame.on('select', () => {
                const attachment = frame.state().get('selection').first()?.toJSON();
                if (!attachment?.url) return;
                const attrs = {
                    src: attachment.url,
                    alt: attachment.alt || attachment.title || '',
                    width: attachment.width || null,
                    height: attachment.height || null,
                };
                if (replaceCurrent && editor.isActive('image')) {
                    editor.chain().focus().updateImageAttrs(attrs).run();
                    setImageAltDraft(attrs.alt);
                } else {
                    editor.chain().focus().setImage(attrs).run();
                }
            });
            frame.open();
            return;
        }
        setImageUrl(replaceCurrent && editor.isActive('image') ? (editor.getAttributes('image')?.src || '') : '');
        setImageUrlOpen(true);
    }, [editor]);

    const uploadImageFile = useCallback(async file => {
        if (!file || !config.ajaxUrl || !config.uploadNonce || !config.canUpload || !editor || editor.isDestroyed) {
            return;
        }
        setUploading(true);
        setUploadError('');
        const formData = new FormData();
        formData.append('action', config.uploadAction || 'oyiso_post_editor_upload_image');
        formData.append('nonce', config.uploadNonce);
        formData.append('post_id', String(config.postId || 0));
        formData.append('file', file, file.name || 'pasted-image.png');
        try {
            const res = await fetch(config.ajaxUrl, {
                method: 'POST',
                credentials: 'same-origin',
                body: formData,
            });
            const json = await res.json().catch(() => null);
            if (res.ok && json?.success && json.data?.url) {
                editor.chain().focus().setImage({
                    src: json.data.url,
                    alt: json.data.alt || '',
                    width: json.data.width || null,
                    height: json.data.height || null,
                }).run();
            } else {
                setUploadError(json?.data?.message || '图片上传失败。');
            }
        } catch {
            setUploadError('网络异常，图片上传失败。');
        } finally {
            setUploading(false);
        }
    }, [config, editor]);

    useEffect(() => {
        const el = canvasRef.current;
        if (!el || !config.canUpload) return undefined;
        const onPaste = event => {
            if (modeRef.current !== 'visual') return;
            const files = Array.from(event.clipboardData?.files || []).filter(f => f.type?.startsWith('image/'));
            if (!files.length) return;
            event.preventDefault();
            event.stopPropagation();
            files.forEach(file => uploadImageFile(file));
        };
        const onDrop = event => {
            if (modeRef.current !== 'visual') return;
            const files = Array.from(event.dataTransfer?.files || []).filter(f => f.type?.startsWith('image/'));
            if (!files.length) return;
            event.preventDefault();
            event.stopPropagation();
            files.forEach(file => uploadImageFile(file));
        };
        el.addEventListener('paste', onPaste, true);
        el.addEventListener('drop', onDrop, true);
        return () => {
            el.removeEventListener('paste', onPaste, true);
            el.removeEventListener('drop', onDrop, true);
        };
    }, [config.canUpload, uploadImageFile]);

    // Dismiss floating overlays on outside mousedown or inner canvas scroll
    useEffect(() => {
        const onOutsideDown = event => {
            if (!rootRef.current) return;
            if (!rootRef.current.contains(event.target)) {
                setSlashState(null);
                setBubbleState(null);
            }
        };
        const canvasEl = canvasRef.current;
        const onCanvasScroll = () => {
            setSlashState(null);
            setBubbleState(null);
        };
        document.addEventListener('mousedown', onOutsideDown, true);
        canvasEl?.addEventListener('scroll', onCanvasScroll, { passive: true });
        return () => {
            document.removeEventListener('mousedown', onOutsideDown, true);
            canvasEl?.removeEventListener('scroll', onCanvasScroll);
            if (blurTimerRef.current) window.clearTimeout(blurTimerRef.current);
        };
    }, []);

    const slashItems = useMemo(() => [
        {
            id: 'h1',
            label: '标题 1',
            hint: '# 标题',
            keywords: 'h1 heading 标题 一级',
            icon: <Heading1 size={14.5} strokeWidth={1.9} />,
            run: ed => ed.chain().focus().toggleHeading({ level: 1 }).run(),
        },
        {
            id: 'h2',
            label: '标题 2',
            hint: '## 标题',
            keywords: 'h2 heading 标题 二级',
            icon: <Heading2 size={14.5} strokeWidth={1.9} />,
            run: ed => ed.chain().focus().toggleHeading({ level: 2 }).run(),
        },
        {
            id: 'h3',
            label: '标题 3',
            hint: '### 标题',
            keywords: 'h3 heading 标题 三级',
            icon: <Heading3 size={14.5} strokeWidth={1.9} />,
            run: ed => ed.chain().focus().toggleHeading({ level: 3 }).run(),
        },
        {
            id: 'bullet',
            label: '无序列表',
            hint: '- 列表',
            keywords: 'ul bullet list 列表 无序',
            icon: <List size={14.5} strokeWidth={1.9} />,
            run: ed => ed.chain().focus().toggleBulletList().run(),
        },
        {
            id: 'ordered',
            label: '有序列表',
            hint: '1. 列表',
            keywords: 'ol ordered number 列表 有序 编号',
            icon: <ListOrdered size={14.5} strokeWidth={1.9} />,
            run: ed => ed.chain().focus().toggleOrderedList().run(),
        },
        {
            id: 'image',
            label: '插入图片',
            hint: '媒体库',
            keywords: 'img image photo pic media 图片 插图 媒体',
            icon: <ImageIcon size={14.5} strokeWidth={1.9} />,
            run: () => openMediaLibrary(false),
        },
        {
            id: 'table',
            label: '插入表格',
            hint: '3 × 3',
            keywords: 'table grid 表格',
            icon: <TableIcon size={14.5} strokeWidth={1.9} />,
            run: ed => ed.chain().focus().insertTable({ rows: 3, cols: 3, withHeaderRow: true }).run(),
        },
        {
            id: 'quote',
            label: '引用块',
            hint: '> 引用',
            keywords: 'quote blockquote 引用',
            icon: <Quote size={14.5} strokeWidth={1.9} />,
            run: ed => ed.chain().focus().toggleBlockquote().run(),
        },
        {
            id: 'codeblock',
            label: '代码块',
            hint: '```',
            keywords: 'code codeblock pre 代码 代码块',
            icon: <Code2 size={14.5} strokeWidth={1.9} />,
            run: ed => ed.chain().focus().toggleCodeBlock().run(),
        },
        {
            id: 'hr',
            label: '分隔线',
            hint: '---',
            keywords: 'hr divider line 分隔线 分割线',
            icon: <Minus size={14.5} strokeWidth={1.9} />,
            run: ed => ed.chain().focus().setHorizontalRule().run(),
        },
        ...(config.productCards?.enabled ? [{
            id: 'product-cards',
            label: '产品卡片',
            hint: '独立短代码',
            keywords: 'product card shop woo 商品 产品 卡片 短代码',
            icon: <Package size={14.5} strokeWidth={1.9} />,
            run: ed => {
                let metaItems = Array.isArray(window.oyisoPostProductCardsItems) ? window.oyisoPostProductCardsItems : [];
                if (metaItems.length === 0) {
                    const raw = document.getElementById('oyiso-ppc-payload')?.value || '';
                    try {
                        const parsed = JSON.parse(raw);
                        if (Array.isArray(parsed?.items)) metaItems = parsed.items;
                    } catch { /* ignore */ }
                }
                if (metaItems.length > 0) {
                    const docHtml = serializeEditorHtml(ed.getHTML());
                    const pending = metaItems.filter(it => {
                        const pid = Number(it?.product_id) || 0;
                        const vid = Number(it?.variation_id) || 0;
                        if (vid > 0) return !docHtml.includes(`variation="${vid}"`);
                        return pid > 0 ? !docHtml.includes(`id="${pid}"`) : true;
                    });
                    const targetItems = pending.length > 0 ? pending : metaItems;
                    const codes = targetItems.map(it => {
                        const code = buildDeclarativeItemShortcode(it);
                        if (it?.title) stashProductCardPreviewHint(code, [it]);
                        return code;
                    });
                    ed.chain().focus().insertProductCardShortcodes(codes).run();
                    return;
                }
                ed.chain().focus().insertProductCardShortcode('[oyiso_product_cards]').run();
            },
        }] : []),
    ], [openMediaLibrary, config.productCards?.enabled]);

    const filteredSlash = useMemo(() => {
        if (!slashState) return [];
        const insideTable = Boolean(editor?.isActive('table'));
        const base = insideTable ? slashItems.filter(item => item.id !== 'table') : slashItems;
        const q = slashState.query.trim().toLowerCase();
        if (!q) return base;
        return base.filter(item =>
            item.label.toLowerCase().includes(q)
            || item.keywords.toLowerCase().includes(q)
            || item.id.includes(q)
        );
    }, [slashState, slashItems, editor]);

    const executeSlashItem = useCallback(item => {
        if (!editor || !slashState || !item) return;
        editor.chain().focus().deleteRange({ from: slashState.from, to: slashState.to }).run();
        setSlashState(null);
        item.run(editor);
    }, [editor, slashState]);

    useEffect(() => {
        if (!slashState) return;
        slashViewportRef.current?.querySelector('[data-selected="true"]')?.scrollIntoView?.({ block: 'nearest' });
    }, [slashState?.index, slashState?.query]);

    function handleCanvasKeyDownCapture(event) {
        if (!slashState || filteredSlash.length === 0) return;
        if (event.key === 'ArrowDown') {
            event.preventDefault();
            event.stopPropagation();
            setSlashState(prev => (prev ? { ...prev, index: (prev.index + 1) % filteredSlash.length } : null));
        } else if (event.key === 'ArrowUp') {
            event.preventDefault();
            event.stopPropagation();
            setSlashState(prev => (prev ? { ...prev, index: (prev.index - 1 + filteredSlash.length) % filteredSlash.length } : null));
        } else if (event.key === 'Enter' || event.key === 'Tab') {
            event.preventDefault();
            event.stopPropagation();
            executeSlashItem(filteredSlash[slashState.index] || filteredSlash[0]);
        } else if (event.key === 'Escape') {
            event.preventDefault();
            event.stopPropagation();
            setSlashState(null);
        }
    }

    function switchViewMode(nextMode) {
        if (nextMode === mode) return;
        setSlashState(null);
        setBubbleState(null);
        setLinkOpen(false);
        if (nextMode === 'html') {
            const currentHtml = dirtyRef.current && editor && !editor.isDestroyed
                ? serializeEditorHtml(editor.getHTML())
                : (textarea ? textarea.value : htmlSource);
            htmlEditedRef.current = false;
            setHtmlSource(currentHtml);
            setMode('html');
        } else {
            if (htmlEditedRef.current) {
                if (editor && !editor.isDestroyed) {
                    editor.commands.setContent(prepareVisualHtml(htmlSource), { emitUpdate: false });
                }
                writeToTextarea(htmlSource, true);
                htmlEditedRef.current = false;
            }
            setMode('visual');
        }
    }

    function applyBlockType(val) {
        if (!editor) return;
        if (val === 'p') {
            editor.chain().focus().setParagraph().run();
            return;
        }
        const level = Number(String(val).replace('h', ''));
        if (level >= 1 && level <= 4) {
            editor.chain().focus().setHeading({ level }).run();
        }
    }

    function applyLink(event) {
        event?.preventDefault?.();
        if (!editor) return;
        const safe = sanitizeSafeUrl(linkUrl);
        if (!safe) {
            editor.chain().focus().extendMarkRange('link').unsetLink().run();
        } else if (editor.state.selection.empty && !editor.isActive('link')) {
            editor.chain().focus().insertContent({
                type: 'text',
                text: safe,
                marks: [{ type: 'link', attrs: { href: safe } }],
            }).run();
        } else {
            editor.chain().focus().extendMarkRange('link').setLink({ href: safe }).run();
        }
        setLinkOpen(false);
    }

    function applyImageUrl(event) {
        event?.preventDefault?.();
        if (!editor) return;
        const safe = sanitizeSafeUrl(imageUrl);
        if (safe) {
            if (editor.isActive('image')) {
                editor.chain().focus().updateImageAttrs({ src: safe }).run();
            } else {
                editor.chain().focus().setImage({ src: safe }).run();
            }
        }
        setImageUrlOpen(false);
    }

    function resolveSwitchUrl(targetMode) {
        const fallback = config.switchUrls?.[targetMode] || '#';
        try {
            let liveId = Number(config.postId || 0);
            if (!liveId) {
                const idEl = document.getElementById('post_ID');
                const statusEl = document.getElementById('original_post_status');
                const domId = Number(idEl?.value || 0);
                if (domId > 0 && statusEl?.value && statusEl.value !== 'auto-draft') {
                    liveId = domId;
                }
            }
            let url;
            if (liveId > 0 && config.adminPostUrl) {
                url = new URL(config.adminPostUrl, window.location.origin);
                url.searchParams.set('post', String(liveId));
                url.searchParams.set('action', 'edit');
            } else if (config.adminNewUrl) {
                url = new URL(config.adminNewUrl, window.location.origin);
                if (config.postType && config.postType !== 'post') {
                    url.searchParams.set('post_type', config.postType);
                }
            } else {
                url = new URL(fallback, window.location.origin);
            }
            if (targetMode === config.defaultMode) {
                url.searchParams.delete('oyiso_editor');
            } else {
                url.searchParams.set('oyiso_editor', targetMode);
            }
            return url.toString();
        } catch {
            return fallback;
        }
    }

    const isVisual = mode === 'visual';
    const hasLink = Boolean(editor?.isActive('link'));
    if (linkOpen) lastPopoverHasLinkRef.current = hasLink;
    const showRemoveLink = linkOpen ? hasLink : lastPopoverHasLinkRef.current;

    const inTable = Boolean(isVisual && editor?.isActive('table'));
    const hasHeaderRow = inTable ? hasTableHeaderRow(editor) : false;
    const canMergeCells = Boolean(inTable && editor?.can().mergeCells());
    const canSplitCell = Boolean(inTable && editor?.can().splitCell());
    const inImage = Boolean(isVisual && editor?.isActive('image'));
    const inCodeBlock = Boolean(isVisual && editor?.isActive('codeBlock'));
    const activeTextColor = String(editor?.getAttributes('textColor')?.color || '').toLowerCase();
    const activeHighlightColor = String(editor?.getAttributes('highlight')?.color || '').toLowerCase();
    const anyPopoverOpen = colorOpen || linkOpen || alignOpen || outlineOpen || switchOpen || imageUrlOpen;
    const activeHeadingLevel = [1, 2, 3, 4].find(l => editor?.isActive('heading', { level: l })) || 0;
    const blockTypeValue = activeHeadingLevel ? `h${activeHeadingLevel}` : 'p';
    const stats = countDocumentStats(isVisual ? (editor?.getText({ blockSeparator: '\n' }) || '') : htmlSource.replace(/<[^>]+>/g, ' '));
    const outline = outlineOpen ? extractOutline(editor) : [];
    const currentAlign = editor?.getAttributes('heading')?.textAlign || editor?.getAttributes('paragraph')?.textAlign || 'left';
    const currentImageAlign = inImage ? (editor?.getAttributes('image')?.align || 'none') : 'none';
    const currentCodeLang = inCodeBlock ? (editor?.getAttributes('codeBlock')?.language || 'plain') : 'plain';
    const AlignIcon = currentAlign === 'center' ? AlignCenter : currentAlign === 'right' ? AlignRight : AlignLeft;

    return (
        <SettingsTooltipProvider delay={260}>
            <div
                ref={rootRef}
                className={`oyiso-pe-shell oyiso-rich-editor ${fullscreen ? 'is-fullscreen' : ''}`}
                data-oyiso-post-editor="ready"
                data-mode={mode}
            >
                <div ref={stickyHeadRef} className="oyiso-pe-sticky-head">
                <div className="oyiso-pe-toolbar oyiso-rich-editor-toolbar" role="toolbar" aria-label="文章编辑工具栏">
                    <div className="oyiso-rich-editor-tools">
                        <SettingsSelect
                            className="oyiso-pe-block-select"
                            items={BLOCK_TYPE_ITEMS}
                            value={blockTypeValue}
                            disabled={!isVisual || !editor}
                            aria-label="段落与标题级别"
                            onValueChange={applyBlockType}
                        />

                        <span className="oyiso-rich-editor-sep" aria-hidden="true" />

                        <ToolbarButton
                            label="加粗"
                            disabled={!isVisual || !editor}
                            active={isVisual && Boolean(editor?.isActive('bold'))}
                            onClick={() => editor?.chain().focus().toggleBold().run()}
                        >
                            <Bold size={14} strokeWidth={2.2} aria-hidden="true" />
                        </ToolbarButton>
                        <ToolbarButton
                            label="斜体"
                            disabled={!isVisual || !editor}
                            active={isVisual && Boolean(editor?.isActive('italic'))}
                            onClick={() => editor?.chain().focus().toggleItalic().run()}
                        >
                            <Italic size={14} strokeWidth={2} aria-hidden="true" />
                        </ToolbarButton>
                        <ToolbarButton
                            label="下划线"
                            disabled={!isVisual || !editor}
                            active={isVisual && Boolean(editor?.isActive('underline'))}
                            onClick={() => editor?.chain().focus().toggleUnderline().run()}
                        >
                            <Underline size={14} strokeWidth={2} aria-hidden="true" />
                        </ToolbarButton>
                        <ToolbarButton
                            label="删除线"
                            disabled={!isVisual || !editor}
                            active={isVisual && Boolean(editor?.isActive('strike'))}
                            onClick={() => editor?.chain().focus().toggleStrike().run()}
                        >
                            <Strikethrough size={14} strokeWidth={2} aria-hidden="true" />
                        </ToolbarButton>
                        <ToolbarButton
                            label="行内代码"
                            disabled={!isVisual || !editor}
                            active={isVisual && Boolean(editor?.isActive('code'))}
                            onClick={() => editor?.chain().focus().toggleCode().run()}
                        >
                            <Code size={14} strokeWidth={2} aria-hidden="true" />
                        </ToolbarButton>

                        <Popover.Root modal={false} open={colorOpen} onOpenChange={setColorOpen}>
                            <SettingsTooltip content="颜色与高亮">
                                <Popover.Trigger
                                    type="button"
                                    className="oyiso-rich-editor-btn"
                                    disabled={!isVisual || !editor}
                                    data-active={isVisual && (editor?.isActive('textColor') || editor?.isActive('highlight')) ? 'true' : undefined}
                                    aria-label="文字颜色与高亮"
                                    onMouseDown={e => e.preventDefault()}
                                >
                                    <Palette size={14} strokeWidth={2} aria-hidden="true" />
                                </Popover.Trigger>
                            </SettingsTooltip>
                            <Popover.Portal>
                                <Popover.Positioner className="oyiso-settings-popup-positioner" sideOffset={6} align="start" collisionPadding={12} positionMethod="fixed">
                                    <Popover.Popup
                                        initialFocus={openType => openType === 'keyboard'}
                                        finalFocus={closeType => closeType === 'keyboard'}
                                        className="oyiso-pe-color-popover oyiso-settings-popup"
                                    >
                                        <div className="oyiso-pe-color-label">文字颜色</div>
                                        <div className="oyiso-pe-swatch-row">
                                            {TEXT_COLORS.map(item => (
                                                <SettingsTooltip key={item.label} content={item.label}>
                                                    <button
                                                        type="button"
                                                        className={`oyiso-pe-swatch ${!item.color ? 'is-reset' : ''}`}
                                                        data-active={item.color && activeTextColor === item.color.toLowerCase() ? 'true' : undefined}
                                                        aria-label={item.label}
                                                        style={item.color ? { background: item.color } : undefined}
                                                        onMouseDown={e => e.preventDefault()}
                                                        onClick={() => {
                                                            if (item.color) editor?.chain().focus().setTextColor(item.color).run();
                                                            else editor?.chain().focus().unsetTextColor().run();
                                                            setColorOpen(false);
                                                        }}
                                                    >
                                                        {!item.color ? <X size={11} aria-hidden="true" /> : null}
                                                    </button>
                                                </SettingsTooltip>
                                            ))}
                                        </div>
                                        <div className="oyiso-pe-color-label">背景高亮</div>
                                        <div className="oyiso-pe-swatch-row">
                                            {HIGHLIGHT_COLORS.map(item => (
                                                <SettingsTooltip key={item.label} content={item.label}>
                                                    <button
                                                        type="button"
                                                        className={`oyiso-pe-swatch ${!item.color ? 'is-reset' : ''}`}
                                                        data-active={item.color && activeHighlightColor === item.color.toLowerCase() ? 'true' : undefined}
                                                        aria-label={item.label}
                                                        style={item.color ? { background: item.color } : undefined}
                                                        onMouseDown={e => e.preventDefault()}
                                                        onClick={() => {
                                                            if (item.color) editor?.chain().focus().setHighlight(item.color).run();
                                                            else editor?.chain().focus().unsetHighlight().run();
                                                            setColorOpen(false);
                                                        }}
                                                    >
                                                        {!item.color ? <X size={11} aria-hidden="true" /> : null}
                                                    </button>
                                                </SettingsTooltip>
                                            ))}
                                        </div>
                                    </Popover.Popup>
                                </Popover.Positioner>
                            </Popover.Portal>
                        </Popover.Root>

                        <Popover.Root
                            modal={false}
                            open={linkOpen}
                            onOpenChange={open => {
                                if (open && editor) setLinkUrl(String(editor.getAttributes('link')?.href || ''));
                                setLinkOpen(open);
                            }}
                        >
                            <SettingsTooltip content="链接">
                                <Popover.Trigger
                                    type="button"
                                    className="oyiso-rich-editor-btn"
                                    disabled={!isVisual || !editor}
                                    data-active={isVisual && hasLink ? 'true' : undefined}
                                    aria-label="插入或编辑链接"
                                    aria-pressed={isVisual && hasLink ? 'true' : 'false'}
                                    onMouseDown={e => e.preventDefault()}
                                >
                                    <Link2 size={14} strokeWidth={2} aria-hidden="true" />
                                </Popover.Trigger>
                            </SettingsTooltip>
                            <Popover.Portal>
                                <Popover.Positioner className="oyiso-settings-popup-positioner" align="start" sideOffset={6} collisionPadding={12} positionMethod="fixed">
                                    <Popover.Popup
                                        finalFocus={closeType => closeType === 'keyboard'}
                                        className="oyiso-rich-editor-link-popover"
                                        aria-label="设置链接地址"
                                    >
                                        <form onSubmit={applyLink} noValidate className="oyiso-rich-editor-link-row">
                                            <SettingsInput
                                                type="text"
                                                inputMode="url"
                                                className="oyiso-rich-editor-link-input"
                                                placeholder="https://example.com"
                                                value={linkUrl}
                                                onChange={e => setLinkUrl(e.target.value)}
                                                autoFocus
                                            />
                                            <SettingsButton type="submit" variant="primary" size="sm">
                                                应用
                                            </SettingsButton>
                                            {showRemoveLink ? (
                                                <SettingsTooltip content="移除链接">
                                                    <button
                                                        type="button"
                                                        className="oyiso-rich-editor-btn oyiso-rich-editor-btn--danger"
                                                        aria-label="移除链接"
                                                        onClick={() => {
                                                            editor?.chain().focus().extendMarkRange('link').unsetLink().run();
                                                            setLinkOpen(false);
                                                        }}
                                                    >
                                                        <Unlink size={14} strokeWidth={2} aria-hidden="true" />
                                                    </button>
                                                </SettingsTooltip>
                                            ) : null}
                                        </form>
                                    </Popover.Popup>
                                </Popover.Positioner>
                            </Popover.Portal>
                        </Popover.Root>

                        <span className="oyiso-rich-editor-sep" aria-hidden="true" />

                        <ToolbarButton
                            label="无序列表"
                            disabled={!isVisual || !editor}
                            active={isVisual && Boolean(editor?.isActive('bulletList'))}
                            onClick={() => editor?.chain().focus().toggleBulletList().run()}
                        >
                            <List size={14} strokeWidth={2} aria-hidden="true" />
                        </ToolbarButton>
                        <ToolbarButton
                            label="有序列表"
                            disabled={!isVisual || !editor}
                            active={isVisual && Boolean(editor?.isActive('orderedList'))}
                            onClick={() => editor?.chain().focus().toggleOrderedList().run()}
                        >
                            <ListOrdered size={14} strokeWidth={2} aria-hidden="true" />
                        </ToolbarButton>

                        <Popover.Root modal={false} open={alignOpen} onOpenChange={setAlignOpen}>
                            <SettingsTooltip content="对齐方式">
                                <Popover.Trigger
                                    type="button"
                                    className="oyiso-rich-editor-btn"
                                    disabled={!isVisual || !editor}
                                    data-active={isVisual && currentAlign !== 'left' ? 'true' : undefined}
                                    aria-label="对齐方式"
                                    onMouseDown={e => e.preventDefault()}
                                >
                                    <AlignIcon size={14} strokeWidth={2} aria-hidden="true" />
                                </Popover.Trigger>
                            </SettingsTooltip>
                            <Popover.Portal>
                                <Popover.Positioner className="oyiso-settings-popup-positioner" sideOffset={6} align="center" collisionPadding={12} positionMethod="fixed">
                                    <Popover.Popup
                                        initialFocus={openType => openType === 'keyboard'}
                                        finalFocus={closeType => closeType === 'keyboard'}
                                        className="oyiso-pe-align-popover oyiso-settings-popup"
                                    >
                                        {[
                                            { val: 'left', label: '左对齐', icon: <AlignLeft size={14} strokeWidth={2} /> },
                                            { val: 'center', label: '居中对齐', icon: <AlignCenter size={14} strokeWidth={2} /> },
                                            { val: 'right', label: '右对齐', icon: <AlignRight size={14} strokeWidth={2} /> },
                                        ].map(opt => (
                                            <SettingsTooltip key={opt.val} content={opt.label}>
                                                <button
                                                    type="button"
                                                    className="oyiso-rich-editor-btn"
                                                    data-active={currentAlign === opt.val ? 'true' : undefined}
                                                    aria-label={opt.label}
                                                    onClick={() => {
                                                        editor?.chain().focus().setTextAlign(opt.val).run();
                                                        setAlignOpen(false);
                                                    }}
                                                >
                                                    {opt.icon}
                                                </button>
                                            </SettingsTooltip>
                                        ))}
                                    </Popover.Popup>
                                </Popover.Positioner>
                            </Popover.Portal>
                        </Popover.Root>

                        <span className="oyiso-rich-editor-sep" aria-hidden="true" />

                        <Popover.Root modal={false} open={imageUrlOpen} onOpenChange={setImageUrlOpen}>
                            <SettingsTooltip content="插入图片（媒体库）">
                                <Popover.Trigger
                                    type="button"
                                    className="oyiso-rich-editor-btn"
                                    disabled={!isVisual || !editor}
                                    data-active={inImage ? 'true' : undefined}
                                    aria-label="插入图片（媒体库）"
                                    onMouseDown={e => e.preventDefault()}
                                    onClick={e => {
                                        if (typeof window.wp?.media === 'function') {
                                            e.preventDefault();
                                            openMediaLibrary(false);
                                        } else {
                                            setImageUrl('');
                                        }
                                    }}
                                >
                                    <ImageIcon size={14} strokeWidth={2} aria-hidden="true" />
                                </Popover.Trigger>
                            </SettingsTooltip>
                            <Popover.Portal>
                                <Popover.Positioner className="oyiso-settings-popup-positioner" sideOffset={6} align="start" collisionPadding={12} positionMethod="fixed">
                                    <Popover.Popup
                                        finalFocus={closeType => closeType === 'keyboard'}
                                        className="oyiso-rich-editor-link-popover"
                                        aria-label="插入图片地址"
                                    >
                                        <form onSubmit={applyImageUrl} noValidate className="oyiso-rich-editor-link-row">
                                            <SettingsInput
                                                type="text"
                                                inputMode="url"
                                                className="oyiso-rich-editor-link-input"
                                                placeholder="输入图片地址 https://..."
                                                value={imageUrl}
                                                onChange={e => setImageUrl(e.target.value)}
                                                autoFocus
                                            />
                                            <SettingsButton type="submit" variant="primary" size="sm">
                                                插入
                                            </SettingsButton>
                                        </form>
                                    </Popover.Popup>
                                </Popover.Positioner>
                            </Popover.Portal>
                        </Popover.Root>

                        <ToolbarButton
                            label={inTable ? '当前位于表格内' : '插入表格 (3×3)'}
                            disabled={!isVisual || !editor || inTable}
                            active={inTable}
                            onClick={() => editor?.chain().focus().insertTable({ rows: 3, cols: 3, withHeaderRow: true }).run()}
                        >
                            <TableIcon size={14} strokeWidth={2} aria-hidden="true" />
                        </ToolbarButton>
                        <ToolbarButton
                            label="引用"
                            disabled={!isVisual || !editor}
                            active={isVisual && Boolean(editor?.isActive('blockquote'))}
                            onClick={() => editor?.chain().focus().toggleBlockquote().run()}
                        >
                            <Quote size={14} strokeWidth={2} aria-hidden="true" />
                        </ToolbarButton>
                        <ToolbarButton
                            label="代码块"
                            disabled={!isVisual || !editor}
                            active={inCodeBlock}
                            onClick={() => editor?.chain().focus().toggleCodeBlock().run()}
                        >
                            <Code2 size={14} strokeWidth={2} aria-hidden="true" />
                        </ToolbarButton>
                        <ToolbarButton
                            label="分隔线"
                            disabled={!isVisual || !editor}
                            onClick={() => editor?.chain().focus().setHorizontalRule().run()}
                        >
                            <Minus size={14} strokeWidth={2} aria-hidden="true" />
                        </ToolbarButton>

                        <span className="oyiso-rich-editor-sep" aria-hidden="true" />

                        <ToolbarButton
                            label="撤销"
                            disabled={!isVisual || !editor?.can().undo()}
                            onClick={() => editor?.chain().focus().undo().run()}
                        >
                            <Undo2 size={14} strokeWidth={2} aria-hidden="true" />
                        </ToolbarButton>
                        <ToolbarButton
                            label="重做"
                            disabled={!isVisual || !editor?.can().redo()}
                            onClick={() => editor?.chain().focus().redo().run()}
                        >
                            <Redo2 size={14} strokeWidth={2} aria-hidden="true" />
                        </ToolbarButton>
                    </div>

                    <div className="oyiso-pe-toolbar-right">
                        <SettingsSegmentedControl
                            className="oyiso-rich-editor-mode"
                            ariaLabel="编辑模式"
                            size="sm"
                            value={mode}
                            onValueChange={switchViewMode}
                            items={[
                                {
                                    value: 'visual',
                                    label: '可视化',
                                    itemProps: { 'data-editor-mode': 'visual' },
                                },
                                {
                                    value: 'html',
                                    label: 'HTML',
                                    icon: <Code2 size={12.5} strokeWidth={2} aria-hidden="true" />,
                                    itemProps: { 'data-editor-mode': 'html' },
                                },
                            ]}
                        />

                        <Popover.Root modal={false} open={outlineOpen} onOpenChange={setOutlineOpen}>
                            <SettingsTooltip content="目录大纲">
                                <Popover.Trigger
                                    type="button"
                                    className="oyiso-rich-editor-btn"
                                    disabled={!isVisual || !editor}
                                    aria-label="目录大纲"
                                    onMouseDown={e => e.preventDefault()}
                                >
                                    <ListTree size={14} strokeWidth={2} aria-hidden="true" />
                                </Popover.Trigger>
                            </SettingsTooltip>
                            <Popover.Portal>
                                <Popover.Positioner className="oyiso-settings-popup-positioner" sideOffset={6} align="end" collisionPadding={12} positionMethod="fixed">
                                    <Popover.Popup
                                        initialFocus={openType => openType === 'keyboard'}
                                        finalFocus={closeType => closeType === 'keyboard'}
                                        className="oyiso-pe-outline-popover oyiso-settings-popup"
                                    >
                                        <div className="oyiso-pe-outline-head">目录大纲</div>
                                        {outline.length === 0 ? (
                                            <div className="oyiso-pe-outline-empty">使用 H1–H4 标题自动生成大纲</div>
                                        ) : (
                                            <OverlayScrollBox
                                                className="oyiso-pe-outline-scroll"
                                                viewportClassName="oyiso-pe-outline-viewport"
                                                contentClassName="oyiso-pe-outline-content"
                                            >
                                                <div className="oyiso-pe-outline-list">
                                                    {outline.map((item, idx) => (
                                                        <button
                                                            key={`${item.pos}-${idx}`}
                                                            type="button"
                                                            className="oyiso-pe-outline-item"
                                                            style={{ paddingInlineStart: `${10 + (item.level - 1) * 12}px` }}
                                                            onClick={() => {
                                                                editor?.chain().focus().setTextSelection(item.pos + 1).scrollIntoView().run();
                                                                setOutlineOpen(false);
                                                            }}
                                                        >
                                                            <span className="oyiso-pe-outline-tag">H{item.level}</span>
                                                            <span className="oyiso-pe-outline-text">{item.text}</span>
                                                        </button>
                                                    ))}
                                                </div>
                                            </OverlayScrollBox>
                                        )}
                                    </Popover.Popup>
                                </Popover.Positioner>
                            </Popover.Portal>
                        </Popover.Root>

                        <ToolbarButton
                            label={fullscreen ? '退出全屏 (Esc)' : '全屏专注'}
                            active={fullscreen}
                            onClick={() => setFullscreen(v => !v)}
                        >
                            {fullscreen
                                ? <Minimize2 size={14} strokeWidth={2} aria-hidden="true" />
                                : <Maximize2 size={14} strokeWidth={2} aria-hidden="true" />}
                        </ToolbarButton>

                        {config.switchUrls ? (
                            <Menu.Root modal={false} open={switchOpen} onOpenChange={setSwitchOpen}>
                                <SettingsTooltip content="切换编辑器">
                                    <Menu.Trigger
                                        type="button"
                                        className="oyiso-rich-editor-btn"
                                        aria-label="切换编辑器"
                                        onMouseDown={e => e.preventDefault()}
                                    >
                                        <ArrowLeftRight size={14} strokeWidth={2} aria-hidden="true" />
                                    </Menu.Trigger>
                                </SettingsTooltip>
                                <Menu.Portal>
                                    <Menu.Positioner className="oyiso-settings-popup-positioner" sideOffset={6} align="end" collisionPadding={12} positionMethod="fixed">
                                        <Menu.Popup
                                            finalFocus={closeType => closeType === 'keyboard'}
                                            className="oyiso-settings-popup oyiso-settings-menu oyiso-pe-switch-menu"
                                        >
                                            <Menu.Item
                                                className="oyiso-settings-popup-item oyiso-pe-menu-item"
                                                render={<a href={resolveSwitchUrl('block')} />}
                                            >
                                                <span>{config.defaultMode === 'block' ? '切回区块编辑器' : '临时切至区块编辑器'}</span>
                                                {config.defaultMode === 'block' ? <span className="oyiso-pe-menu-badge">默认</span> : null}
                                            </Menu.Item>
                                            <Menu.Item
                                                className="oyiso-settings-popup-item oyiso-pe-menu-item"
                                                render={<a href={resolveSwitchUrl('classic')} />}
                                            >
                                                <span>{config.defaultMode === 'classic' ? '切回经典编辑器' : '临时切至经典编辑器'}</span>
                                                {config.defaultMode === 'classic' ? <span className="oyiso-pe-menu-badge">默认</span> : null}
                                            </Menu.Item>
                                            {config.settingsUrl ? (
                                                <>
                                                    <Menu.Separator className="oyiso-settings-menu-separator" />
                                                    <Menu.Item
                                                        className="oyiso-settings-popup-item oyiso-pe-menu-item"
                                                        render={<a href={config.settingsUrl} />}
                                                    >
                                                        <span>默认编辑器设置</span>
                                                        <ExternalLink size={12.5} strokeWidth={1.9} aria-hidden="true" />
                                                    </Menu.Item>
                                                </>
                                            ) : null}
                                        </Menu.Popup>
                                    </Menu.Positioner>
                                </Menu.Portal>
                            </Menu.Root>
                        ) : null}
                    </div>
                </div>

                {/* Complex Gutenberg Block Safety Notice */}
                {showComplexNotice ? (
                    <div className="oyiso-pe-notice" role="status">
                        <TriangleAlert size={14} strokeWidth={2} aria-hidden="true" />
                        <span>检测到内容含区块编辑器专属模块，建议临时切回区块编辑器以免丢失区块结构。</span>
                        {config.switchUrls?.block ? (
                            <a href={config.switchUrls.block} className="oyiso-pe-notice-link">切回区块编辑器</a>
                        ) : null}
                        <button
                            type="button"
                            className="oyiso-pe-notice-close"
                            aria-label="关闭提示"
                            onClick={() => setShowComplexNotice(false)}
                        >
                            <X size={13} aria-hidden="true" />
                        </button>
                    </div>
                ) : null}

                {/* Contextual Table Bar */}
                {inTable ? (
                    <div className="oyiso-pe-context-bar" data-oyiso-pe-table-bar="">
                        <span className="oyiso-pe-context-title">
                            <TableIcon size={13} aria-hidden="true" /> 表格
                        </span>
                        <button type="button" className="oyiso-pe-chip" onMouseDown={e => e.preventDefault()} onClick={() => editor.chain().focus().addRowBefore().run()}>
                            <Rows3 size={12.5} aria-hidden="true" /> 前插行
                        </button>
                        <button type="button" className="oyiso-pe-chip" onMouseDown={e => e.preventDefault()} onClick={() => editor.chain().focus().addRowAfter().run()}>
                            <Plus size={12.5} aria-hidden="true" /> 后插行
                        </button>
                        <button type="button" className="oyiso-pe-chip" onMouseDown={e => e.preventDefault()} onClick={() => editor.chain().focus().deleteRow().run()}>
                            删行
                        </button>
                        <span className="oyiso-rich-editor-sep" aria-hidden="true" />
                        <button type="button" className="oyiso-pe-chip" onMouseDown={e => e.preventDefault()} onClick={() => editor.chain().focus().addColumnBefore().run()}>
                            <Columns3 size={12.5} aria-hidden="true" /> 左插列
                        </button>
                        <button type="button" className="oyiso-pe-chip" onMouseDown={e => e.preventDefault()} onClick={() => editor.chain().focus().addColumnAfter().run()}>
                            <Plus size={12.5} aria-hidden="true" /> 右插列
                        </button>
                        <button type="button" className="oyiso-pe-chip" onMouseDown={e => e.preventDefault()} onClick={() => editor.chain().focus().deleteColumn().run()}>
                            删列
                        </button>
                        <span className="oyiso-rich-editor-sep" aria-hidden="true" />
                        <button
                            type="button"
                            className="oyiso-pe-chip"
                            data-active={hasHeaderRow ? 'true' : undefined}
                            onMouseDown={e => e.preventDefault()}
                            onClick={() => editor.chain().focus().toggleHeaderRow().run()}
                        >
                            表头行
                        </button>
                        {canMergeCells ? (
                            <button type="button" className="oyiso-pe-chip" onMouseDown={e => e.preventDefault()} onClick={() => editor.chain().focus().mergeCells().run()}>
                                <TableCellsMerge size={12.5} aria-hidden="true" /> 合并
                            </button>
                        ) : null}
                        {canSplitCell ? (
                            <button type="button" className="oyiso-pe-chip" onMouseDown={e => e.preventDefault()} onClick={() => editor.chain().focus().splitCell().run()}>
                                <TableCellsSplit size={12.5} aria-hidden="true" /> 拆分
                            </button>
                        ) : null}
                        <button type="button" className="oyiso-pe-chip is-danger" onMouseDown={e => e.preventDefault()} onClick={() => editor.chain().focus().deleteTable().run()}>
                            <Trash2 size={12.5} aria-hidden="true" /> 删表
                        </button>
                    </div>
                ) : null}

                {/* Contextual Image Bar */}
                {inImage ? (
                    <div className="oyiso-pe-context-bar" data-oyiso-pe-image-bar="">
                        <span className="oyiso-pe-context-title">
                            <ImageIcon size={13} aria-hidden="true" /> 图片
                        </span>
                        {[
                            { value: 'none', label: '默认' },
                            { value: 'left', label: '左对齐' },
                            { value: 'center', label: '居中' },
                            { value: 'right', label: '右对齐' },
                            { value: 'full', label: '通栏' },
                        ].map(opt => (
                            <button
                                key={opt.value}
                                type="button"
                                className="oyiso-pe-chip"
                                data-active={currentImageAlign === opt.value ? 'true' : undefined}
                                onMouseDown={e => e.preventDefault()}
                                onClick={() => editor.chain().focus().updateImageAttrs({ align: opt.value }).run()}
                            >
                                {opt.label}
                            </button>
                        ))}
                        <span className="oyiso-rich-editor-sep" aria-hidden="true" />
                        <SettingsInput
                            type="text"
                            className="oyiso-pe-alt-input"
                            placeholder="图片替代文本 (Alt)"
                            value={imageAltDraft}
                            onChange={e => {
                                setImageAltDraft(e.target.value);
                                editor.commands.updateImageAttrs({ alt: e.target.value });
                            }}
                        />
                        <button type="button" className="oyiso-pe-chip" onMouseDown={e => e.preventDefault()} onClick={() => openMediaLibrary(true)}>
                            替换
                        </button>
                        <button type="button" className="oyiso-pe-chip is-danger" onMouseDown={e => e.preventDefault()} onClick={() => editor.chain().focus().deleteSelection().run()}>
                            <Trash2 size={12.5} aria-hidden="true" /> 删除
                        </button>
                    </div>
                ) : null}

                {/* Contextual Code Block Language Bar */}
                {inCodeBlock ? (
                    <div className="oyiso-pe-context-bar" data-oyiso-pe-code-bar="">
                        <span className="oyiso-pe-context-title">
                            <Code2 size={13} aria-hidden="true" /> 代码块语言
                        </span>
                        <SettingsSelect
                            className="oyiso-pe-lang-select"
                            items={CODE_LANGUAGES}
                            value={currentCodeLang}
                            aria-label="代码块语言"
                            onValueChange={val => editor.chain().focus().updateAttributes('codeBlock', { language: val === 'plain' ? null : val }).run()}
                        />
                    </div>
                ) : null}
                </div>

                {/* Editor Surface */}
                <div
                    ref={canvasRef}
                    className="oyiso-pe-canvas-wrap"
                    onKeyDownCapture={handleCanvasKeyDownCapture}
                >
                    {isVisual ? (
                        <EditorContent editor={editor} className="oyiso-pe-canvas" />
                    ) : (
                        <textarea
                            className="oyiso-pe-html-source"
                            aria-label="HTML 源码"
                            spellCheck={false}
                            value={htmlSource}
                            onChange={e => {
                                htmlEditedRef.current = true;
                                setHtmlSource(e.target.value);
                                writeToTextarea(e.target.value, true);
                            }}
                        />
                    )}
                </div>

                {/* Floating Selection Bubble */}
                {isVisual && bubbleState && !slashState && !anyPopoverOpen ? (
                    <div
                        className="oyiso-pe-bubble"
                        style={{ top: `${bubbleState.top}px`, left: `${bubbleState.left}px` }}
                        role="toolbar"
                        aria-label="选区格式工具栏"
                    >
                        <SettingsTooltip content="加粗" side="top">
                            <button
                                type="button"
                                className="oyiso-pe-bubble-btn"
                                data-active={editor?.isActive('bold') ? 'true' : undefined}
                                aria-label="加粗"
                                onMouseDown={e => e.preventDefault()}
                                onClick={() => editor?.chain().focus().toggleBold().run()}
                            >
                                <Bold size={13.5} strokeWidth={2.2} />
                            </button>
                        </SettingsTooltip>
                        <SettingsTooltip content="斜体" side="top">
                            <button
                                type="button"
                                className="oyiso-pe-bubble-btn"
                                data-active={editor?.isActive('italic') ? 'true' : undefined}
                                aria-label="斜体"
                                onMouseDown={e => e.preventDefault()}
                                onClick={() => editor?.chain().focus().toggleItalic().run()}
                            >
                                <Italic size={13.5} strokeWidth={2} />
                            </button>
                        </SettingsTooltip>
                        <SettingsTooltip content="下划线" side="top">
                            <button
                                type="button"
                                className="oyiso-pe-bubble-btn"
                                data-active={editor?.isActive('underline') ? 'true' : undefined}
                                aria-label="下划线"
                                onMouseDown={e => e.preventDefault()}
                                onClick={() => editor?.chain().focus().toggleUnderline().run()}
                            >
                                <Underline size={13.5} strokeWidth={2} />
                            </button>
                        </SettingsTooltip>
                        <SettingsTooltip content="删除线" side="top">
                            <button
                                type="button"
                                className="oyiso-pe-bubble-btn"
                                data-active={editor?.isActive('strike') ? 'true' : undefined}
                                aria-label="删除线"
                                onMouseDown={e => e.preventDefault()}
                                onClick={() => editor?.chain().focus().toggleStrike().run()}
                            >
                                <Strikethrough size={13.5} strokeWidth={2} />
                            </button>
                        </SettingsTooltip>
                        <SettingsTooltip content="行内代码" side="top">
                            <button
                                type="button"
                                className="oyiso-pe-bubble-btn"
                                data-active={editor?.isActive('code') ? 'true' : undefined}
                                aria-label="行内代码"
                                onMouseDown={e => e.preventDefault()}
                                onClick={() => editor?.chain().focus().toggleCode().run()}
                            >
                                <Code size={13.5} strokeWidth={2} />
                            </button>
                        </SettingsTooltip>
                        <SettingsTooltip content="高亮" side="top">
                            <button
                                type="button"
                                className="oyiso-pe-bubble-btn"
                                data-active={editor?.isActive('highlight') ? 'true' : undefined}
                                aria-label="高亮"
                                onMouseDown={e => e.preventDefault()}
                                onClick={() => {
                                    if (editor?.isActive('highlight')) {
                                        editor.chain().focus().unsetHighlight().run();
                                    } else {
                                        editor?.chain().focus().setHighlight('#fef08a').run();
                                    }
                                }}
                            >
                                <Highlighter size={13.5} strokeWidth={2} />
                            </button>
                        </SettingsTooltip>
                        <SettingsTooltip content="链接" side="top">
                            <button
                                type="button"
                                className="oyiso-pe-bubble-btn"
                                data-active={hasLink ? 'true' : undefined}
                                aria-label="链接"
                                onMouseDown={e => e.preventDefault()}
                                onClick={() => {
                                    setLinkUrl(String(editor?.getAttributes('link')?.href || ''));
                                    setLinkOpen(true);
                                }}
                            >
                                <Link2 size={13.5} strokeWidth={2} />
                            </button>
                        </SettingsTooltip>
                    </div>
                ) : null}

                {/* Floating Slash Command Menu */}
                {isVisual && slashState && filteredSlash.length > 0 ? (
                    <div
                        className="oyiso-pe-slash-menu"
                        style={{ top: `${slashState.top}px`, left: `${slashState.left}px` }}
                        data-oyiso-pe-slash-menu=""
                    >
                        <OverlayScrollBox
                            className="oyiso-pe-slash-scroll"
                            style={{ maxBlockSize: `${slashState.maxHeight || 312}px` }}
                            viewportClassName="oyiso-pe-slash-viewport"
                            contentClassName="oyiso-pe-slash-content"
                            viewportRef={slashViewportRef}
                        >
                            <div role="listbox" aria-label="快捷插入菜单" className="oyiso-pe-slash-list">
                                {filteredSlash.map((item, idx) => (
                                    <button
                                        key={item.id}
                                        type="button"
                                        role="option"
                                        aria-selected={idx === slashState.index ? 'true' : 'false'}
                                        className="oyiso-pe-slash-item"
                                        data-selected={idx === slashState.index ? 'true' : undefined}
                                        onMouseDown={e => e.preventDefault()}
                                        onMouseEnter={() => setSlashState(prev => (prev ? { ...prev, index: idx } : null))}
                                        onClick={() => executeSlashItem(item)}
                                    >
                                        <span className="oyiso-pe-slash-icon">{item.icon}</span>
                                        <span className="oyiso-pe-slash-label">{item.label}</span>
                                        <span className="oyiso-pe-slash-hint">{item.hint}</span>
                                    </button>
                                ))}
                            </div>
                        </OverlayScrollBox>
                    </div>
                ) : null}

                {/* Status Bar */}
                <div className="oyiso-pe-status">
                    <div className="oyiso-pe-status-left">
                        <span>{stats.words} 字</span>
                        {stats.minutes > 0 ? <span>约 {stats.minutes} 分钟阅读</span> : null}
                        {uploading ? (
                            <span className="oyiso-pe-status-uploading">
                                <LoaderCircle size={12.5} className="oyiso-pe-spin" aria-hidden="true" /> 正在上传图片…
                            </span>
                        ) : null}
                        {uploadError ? <span className="oyiso-pe-status-error">{uploadError}</span> : null}
                    </div>
                    <div className="oyiso-pe-status-right">
                        <span>输入 <code>/</code> 插入块 · 支持 Markdown 与粘贴传图</span>
                    </div>
                </div>
            </div>
        </SettingsTooltipProvider>
    );
}

function mountOyisoPostEditor() {
    const host = document.getElementById('oyiso-post-editor-root');
    const textarea = document.getElementById('content');
    if (!host || !textarea || host.dataset.mounted === '1') return;
    host.dataset.mounted = '1';
    const root = createRoot(host);
    root.render(<OyisoPostEditorApp textarea={textarea} config={window.oyisoPostEditor || {}} />);
}

if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', mountOyisoPostEditor, { once: true });
} else {
    mountOyisoPostEditor();
}
