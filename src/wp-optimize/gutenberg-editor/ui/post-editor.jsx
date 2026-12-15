import { createRoot, useCallback, useEffect, useMemo, useRef, useState } from '@wordpress/element';
import { Popover } from '@base-ui/react/popover';
import { EditorContent, useEditor } from '@tiptap/react';
import StarterKit from '@tiptap/starter-kit';
import {
    AlignCenter,
    AlignLeft,
    AlignRight,
    ArrowLeftRight,
    Bold,
    ChevronDown,
    Code,
    Code2,
    Columns3,
    ExternalLink,
    Heading1,
    Heading2,
    Heading3,
    Heading4,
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
    Palette,
    Pilcrow,
    Plus,
    Quote,
    Redo2,
    Rows3,
    Strikethrough,
    Table as TableIcon,
    Trash2,
    TriangleAlert,
    Underline,
    Undo2,
    Unlink,
    X,
} from 'lucide-react';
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
    sanitizeSafeUrl,
} from './extensions';

const TEXT_COLORS = [
    { color: '', label: '默认' },
    { color: '#141926', label: '墨黑' },
    { color: '#475569', label: '石板灰' },
    { color: '#3858e9', label: '钴蓝' },
    { color: '#0f766e', label: '深青' },
    { color: '#059669', label: '翠绿' },
    { color: '#b45309', label: '琥珀' },
    { color: '#dc2626', label: '绯红' },
];

const HIGHLIGHT_COLORS = [
    { color: '', label: '无高亮' },
    { color: '#fef08a', label: '柠檬黄' },
    { color: '#bbf7d0', label: '薄荷绿' },
    { color: '#bfdbfe', label: '浅晴蓝' },
    { color: '#fecdd3', label: '樱花粉' },
    { color: '#e9d5ff', label: '淡紫' },
];

const CODE_LANGUAGES = [
    { value: '', label: '纯文本' },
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

function ToolButton({ active, disabled, title, onClick, children, className = '' }) {
    return (
        <button
            type="button"
            className={`oyiso-pe-btn ${className}`.trim()}
            data-active={active ? 'true' : undefined}
            disabled={disabled}
            title={title}
            aria-label={title}
            aria-pressed={active ? 'true' : undefined}
            onMouseDown={e => e.preventDefault()}
            onClick={onClick}
        >
            {children}
        </button>
    );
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
    const [headingOpen, setHeadingOpen] = useState(false);
    const [outlineOpen, setOutlineOpen] = useState(false);
    const [switchOpen, setSwitchOpen] = useState(false);
    const [slashState, setSlashState] = useState(null); // { query, from, to, index, top, left }
    const [bubbleState, setBubbleState] = useState(null); // { top, left }
    const [, setTick] = useState(0);

    const rootRef = useRef(null);
    const canvasRef = useRef(null);
    const syncingRef = useRef(false);
    const dirtyRef = useRef(false);
    const lastSyncedRef = useRef(initialHtml);
    const modeRef = useRef(mode);
    modeRef.current = mode;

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
        ],
        content: initialHtml,
        onUpdate({ editor: ed }) {
            const html = normalizeEditorHtml(ed.getHTML());
            setHtmlSource(html);
            writeToTextarea(html, true);
            setTick(t => t + 1);
        },
        onSelectionUpdate({ editor: ed }) {
            setTick(t => t + 1);

            if (ed.isActive('image')) {
                setImageAltDraft(ed.getAttributes('image')?.alt || '');
            }

            // Slash command detection
            const slash = getSlashContext(ed);
            if (slash && rootRef.current) {
                try {
                    const coords = ed.view.coordsAtPos(slash.from);
                    const rootRect = rootRef.current.getBoundingClientRect();
                    setSlashState(prev => ({
                        query: slash.query,
                        from: slash.from,
                        to: slash.to,
                        index: prev && prev.query === slash.query ? prev.index : 0,
                        top: Math.max(48, coords.bottom - rootRect.top + 6),
                        left: Math.max(12, Math.min(rootRect.width - 244, coords.left - rootRect.left)),
                    }));
                } catch {
                    setSlashState(null);
                }
            } else {
                setSlashState(null);
            }

            // Selection bubble toolbar
            const { selection } = ed.state;
            if (!selection.empty && !ed.isActive('image') && !ed.isActive('codeBlock') && rootRef.current) {
                try {
                    const start = ed.view.coordsAtPos(selection.from);
                    const end = ed.view.coordsAtPos(selection.to);
                    const rootRect = rootRef.current.getBoundingClientRect();
                    const center = (start.left + end.right) / 2 - rootRect.left;
                    setBubbleState({
                        top: Math.max(8, start.top - rootRect.top - 46),
                        left: Math.max(132, Math.min(rootRect.width - 132, center)),
                    });
                } catch {
                    setBubbleState(null);
                }
            } else {
                setBubbleState(null);
            }
        },
        onBlur() {
            window.setTimeout(() => setBubbleState(null), 160);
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
                editor.commands.setContent(next, false);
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
            if (!dirtyRef.current && modeRef.current === 'visual') return;
            const out = modeRef.current === 'html'
                ? htmlSource
                : (editor && !editor.isDestroyed ? normalizeEditorHtml(editor.getHTML()) : htmlSource);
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
            if (e.key === 'Escape' && !slashState && !linkOpen && !imageUrlOpen) {
                setFullscreen(false);
            }
        };
        window.addEventListener('keydown', onKey);
        return () => {
            window.removeEventListener('keydown', onKey);
            document.body.classList.remove('oyiso-post-editor-fullscreen-open');
        };
    }, [fullscreen, slashState, linkOpen, imageUrlOpen]);

    // Public interop API
    useEffect(() => {
        if (!editor) return undefined;
        window.oyisoPostEditorApi = {
            getContent: () => (modeRef.current === 'html' ? htmlSource : normalizeEditorHtml(editor.getHTML())),
            setContent: html => {
                const safe = String(html ?? '');
                setHtmlSource(safe);
                editor.commands.setContent(safe, false);
                writeToTextarea(safe, true);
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
    }, [editor, htmlSource, writeToTextarea]);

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

    // Image drag-and-drop & paste upload handler
    useEffect(() => {
        const el = canvasRef.current;
        if (!el || !config.canUpload) return undefined;
        const onPaste = event => {
            if (modeRef.current !== 'visual') return;
            const files = Array.from(event.clipboardData?.files || []).filter(f => f.type?.startsWith('image/'));
            if (!files.length) return;
            event.preventDefault();
            files.forEach(file => uploadImageFile(file));
        };
        const onDrop = event => {
            if (modeRef.current !== 'visual') return;
            const files = Array.from(event.dataTransfer?.files || []).filter(f => f.type?.startsWith('image/'));
            if (!files.length) return;
            event.preventDefault();
            files.forEach(file => uploadImageFile(file));
        };
        el.addEventListener('paste', onPaste);
        el.addEventListener('drop', onDrop);
        return () => {
            el.removeEventListener('paste', onPaste);
            el.removeEventListener('drop', onDrop);
        };
    }, [config.canUpload, uploadImageFile]);

    const slashItems = useMemo(() => [
        {
            id: 'h1',
            label: '标题 1',
            hint: '# 标题',
            keywords: 'h1 heading 标题 一级',
            icon: <Heading1 size={15} strokeWidth={1.9} />,
            run: ed => ed.chain().focus().toggleHeading({ level: 1 }).run(),
        },
        {
            id: 'h2',
            label: '标题 2',
            hint: '## 标题',
            keywords: 'h2 heading 标题 二级',
            icon: <Heading2 size={15} strokeWidth={1.9} />,
            run: ed => ed.chain().focus().toggleHeading({ level: 2 }).run(),
        },
        {
            id: 'h3',
            label: '标题 3',
            hint: '### 标题',
            keywords: 'h3 heading 标题 三级',
            icon: <Heading3 size={15} strokeWidth={1.9} />,
            run: ed => ed.chain().focus().toggleHeading({ level: 3 }).run(),
        },
        {
            id: 'bullet',
            label: '无序列表',
            hint: '- 列表',
            keywords: 'ul bullet list 列表 无序',
            icon: <List size={15} strokeWidth={1.9} />,
            run: ed => ed.chain().focus().toggleBulletList().run(),
        },
        {
            id: 'ordered',
            label: '有序列表',
            hint: '1. 列表',
            keywords: 'ol ordered number 列表 有序 编号',
            icon: <ListOrdered size={15} strokeWidth={1.9} />,
            run: ed => ed.chain().focus().toggleOrderedList().run(),
        },
        {
            id: 'image',
            label: '插入图片',
            hint: '媒体库',
            keywords: 'img image photo pic media 图片 插图 媒体',
            icon: <ImageIcon size={15} strokeWidth={1.9} />,
            run: () => openMediaLibrary(false),
        },
        {
            id: 'table',
            label: '插入表格',
            hint: '3 × 3',
            keywords: 'table grid 表格',
            icon: <TableIcon size={15} strokeWidth={1.9} />,
            run: ed => ed.chain().focus().insertTable({ rows: 3, cols: 3, withHeaderRow: true }).run(),
        },
        {
            id: 'quote',
            label: '引用块',
            hint: '> 引用',
            keywords: 'quote blockquote 引用',
            icon: <Quote size={15} strokeWidth={1.9} />,
            run: ed => ed.chain().focus().toggleBlockquote().run(),
        },
        {
            id: 'codeblock',
            label: '代码块',
            hint: '```',
            keywords: 'code codeblock pre 代码 代码块',
            icon: <Code2 size={15} strokeWidth={1.9} />,
            run: ed => ed.chain().focus().toggleCodeBlock().run(),
        },
        {
            id: 'hr',
            label: '分隔线',
            hint: '---',
            keywords: 'hr divider line 分隔线 分割线',
            icon: <Minus size={15} strokeWidth={1.9} />,
            run: ed => ed.chain().focus().setHorizontalRule().run(),
        },
    ], [openMediaLibrary]);

    const filteredSlash = useMemo(() => {
        if (!slashState) return [];
        const q = slashState.query.trim().toLowerCase();
        if (!q) return slashItems;
        return slashItems.filter(item =>
            item.label.toLowerCase().includes(q)
            || item.keywords.toLowerCase().includes(q)
            || item.id.includes(q)
        );
    }, [slashState, slashItems]);

    const executeSlashItem = useCallback(item => {
        if (!editor || !slashState || !item) return;
        editor.chain().focus().deleteRange({ from: slashState.from, to: slashState.to }).run();
        setSlashState(null);
        item.run(editor);
    }, [editor, slashState]);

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
        if (nextMode === 'html') {
            const currentHtml = editor && !editor.isDestroyed ? normalizeEditorHtml(editor.getHTML()) : htmlSource;
            setHtmlSource(currentHtml);
            setMode('html');
        } else {
            if (editor && !editor.isDestroyed) {
                editor.commands.setContent(htmlSource, false);
            }
            writeToTextarea(htmlSource, true);
            setMode('visual');
        }
    }

    function applyLink(event) {
        event?.preventDefault?.();
        if (!editor) return;
        const safe = sanitizeSafeUrl(linkUrl);
        if (!safe) {
            editor.chain().focus().extendMarkRange('link').unsetLink().run();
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

    const isVisual = mode === 'visual';
    const inTable = Boolean(isVisual && editor?.isActive('table'));
    const inImage = Boolean(isVisual && editor?.isActive('image'));
    const inCodeBlock = Boolean(isVisual && editor?.isActive('codeBlock'));
    const activeHeadingLevel = [1, 2, 3, 4].find(l => editor?.isActive('heading', { level: l })) || 0;
    const blockTypeLabel = activeHeadingLevel ? `标题 ${activeHeadingLevel}` : '正文';
    const stats = countDocumentStats(isVisual ? (editor?.getText({ blockSeparator: '\n' }) || '') : htmlSource.replace(/<[^>]+>/g, ' '));
    const outline = outlineOpen ? extractOutline(editor) : [];
    const currentAlign = editor?.getAttributes('heading')?.textAlign || editor?.getAttributes('paragraph')?.textAlign || 'left';
    const currentImageAlign = inImage ? (editor?.getAttributes('image')?.align || 'none') : 'none';
    const currentCodeLang = inCodeBlock ? (editor?.getAttributes('codeBlock')?.language || '') : '';

    return (
        <div
            ref={rootRef}
            className={`oyiso-pe-shell ${fullscreen ? 'is-fullscreen' : ''}`}
            data-oyiso-post-editor="ready"
            data-mode={mode}
        >
            <div className="oyiso-pe-toolbar" role="toolbar" aria-label="文章编辑工具栏">
                <div className="oyiso-pe-toolbar-group">
                    <ToolButton
                        title="撤销 (Ctrl+Z)"
                        disabled={!isVisual || !editor?.can().undo()}
                        onClick={() => editor?.chain().focus().undo().run()}
                    >
                        <Undo2 size={15} strokeWidth={1.9} />
                    </ToolButton>
                    <ToolButton
                        title="重做 (Ctrl+Y)"
                        disabled={!isVisual || !editor?.can().redo()}
                        onClick={() => editor?.chain().focus().redo().run()}
                    >
                        <Redo2 size={15} strokeWidth={1.9} />
                    </ToolButton>
                </div>

                <span className="oyiso-pe-sep" aria-hidden="true" />

                {/* Block Type Dropdown */}
                <div className="oyiso-pe-toolbar-group">
                    <Popover.Root open={headingOpen} onOpenChange={setHeadingOpen}>
                        <Popover.Trigger
                            className="oyiso-pe-btn oyiso-pe-btn--select"
                            disabled={!isVisual}
                            aria-label="段落与标题级别"
                            onMouseDown={e => e.preventDefault()}
                        >
                            <span>{blockTypeLabel}</span>
                            <ChevronDown size={13} strokeWidth={2} />
                        </Popover.Trigger>
                        <Popover.Portal>
                            <Popover.Positioner sideOffset={6} align="start" className="oyiso-pe-popover-pos">
                                <Popover.Popup className="oyiso-pe-menu">
                                    <button
                                        type="button"
                                        className="oyiso-pe-menu-item"
                                        data-active={!activeHeadingLevel ? 'true' : undefined}
                                        onClick={() => {
                                            editor?.chain().focus().setParagraph().run();
                                            setHeadingOpen(false);
                                        }}
                                    >
                                        <Pilcrow size={14} strokeWidth={1.9} />
                                        <span>正文</span>
                                    </button>
                                    {[
                                        { level: 1, label: '标题 1', icon: <Heading1 size={14} strokeWidth={1.9} /> },
                                        { level: 2, label: '标题 2', icon: <Heading2 size={14} strokeWidth={1.9} /> },
                                        { level: 3, label: '标题 3', icon: <Heading3 size={14} strokeWidth={1.9} /> },
                                        { level: 4, label: '标题 4', icon: <Heading4 size={14} strokeWidth={1.9} /> },
                                    ].map(h => (
                                        <button
                                            key={h.level}
                                            type="button"
                                            className="oyiso-pe-menu-item"
                                            data-active={activeHeadingLevel === h.level ? 'true' : undefined}
                                            onClick={() => {
                                                editor?.chain().focus().toggleHeading({ level: h.level }).run();
                                                setHeadingOpen(false);
                                            }}
                                        >
                                            {h.icon}
                                            <span>{h.label}</span>
                                        </button>
                                    ))}
                                </Popover.Popup>
                            </Popover.Positioner>
                        </Popover.Portal>
                    </Popover.Root>
                </div>

                <span className="oyiso-pe-sep" aria-hidden="true" />

                {/* Inline formatting */}
                <div className="oyiso-pe-toolbar-group">
                    <ToolButton
                        title="粗体 (Ctrl+B)"
                        disabled={!isVisual}
                        active={editor?.isActive('bold')}
                        onClick={() => editor?.chain().focus().toggleBold().run()}
                    >
                        <Bold size={15} strokeWidth={2} />
                    </ToolButton>
                    <ToolButton
                        title="斜体 (Ctrl+I)"
                        disabled={!isVisual}
                        active={editor?.isActive('italic')}
                        onClick={() => editor?.chain().focus().toggleItalic().run()}
                    >
                        <Italic size={15} strokeWidth={1.9} />
                    </ToolButton>
                    <ToolButton
                        title="下划线 (Ctrl+U)"
                        disabled={!isVisual}
                        active={editor?.isActive('underline')}
                        onClick={() => editor?.chain().focus().toggleUnderline().run()}
                    >
                        <Underline size={15} strokeWidth={1.9} />
                    </ToolButton>
                    <ToolButton
                        title="删除线"
                        disabled={!isVisual}
                        active={editor?.isActive('strike')}
                        onClick={() => editor?.chain().focus().toggleStrike().run()}
                    >
                        <Strikethrough size={15} strokeWidth={1.9} />
                    </ToolButton>
                    <ToolButton
                        title="行内代码"
                        disabled={!isVisual}
                        active={editor?.isActive('code')}
                        onClick={() => editor?.chain().focus().toggleCode().run()}
                    >
                        <Code size={15} strokeWidth={1.9} />
                    </ToolButton>

                    {/* Color & Highlight */}
                    <Popover.Root open={colorOpen} onOpenChange={setColorOpen}>
                        <Popover.Trigger
                            className="oyiso-pe-btn"
                            disabled={!isVisual}
                            data-active={editor?.isActive('textColor') || editor?.isActive('highlight') ? 'true' : undefined}
                            title="文字颜色与高亮"
                            aria-label="文字颜色与高亮"
                            onMouseDown={e => e.preventDefault()}
                        >
                            <Palette size={15} strokeWidth={1.9} />
                        </Popover.Trigger>
                        <Popover.Portal>
                            <Popover.Positioner sideOffset={6} align="start" className="oyiso-pe-popover-pos">
                                <Popover.Popup className="oyiso-pe-color-popover">
                                    <div className="oyiso-pe-color-label">文字颜色</div>
                                    <div className="oyiso-pe-swatch-row">
                                        {TEXT_COLORS.map(item => (
                                            <button
                                                key={item.label}
                                                type="button"
                                                className={`oyiso-pe-swatch ${!item.color ? 'is-reset' : ''}`}
                                                title={item.label}
                                                aria-label={item.label}
                                                style={item.color ? { background: item.color } : undefined}
                                                onClick={() => {
                                                    if (item.color) editor?.chain().focus().setTextColor(item.color).run();
                                                    else editor?.chain().focus().unsetTextColor().run();
                                                    setColorOpen(false);
                                                }}
                                            >
                                                {!item.color ? <X size={11} /> : null}
                                            </button>
                                        ))}
                                    </div>
                                    <div className="oyiso-pe-color-label">背景高亮</div>
                                    <div className="oyiso-pe-swatch-row">
                                        {HIGHLIGHT_COLORS.map(item => (
                                            <button
                                                key={item.label}
                                                type="button"
                                                className={`oyiso-pe-swatch ${!item.color ? 'is-reset' : ''}`}
                                                title={item.label}
                                                aria-label={item.label}
                                                style={item.color ? { background: item.color } : undefined}
                                                onClick={() => {
                                                    if (item.color) editor?.chain().focus().setHighlight(item.color).run();
                                                    else editor?.chain().focus().unsetHighlight().run();
                                                    setColorOpen(false);
                                                }}
                                            >
                                                {!item.color ? <X size={11} /> : null}
                                            </button>
                                        ))}
                                    </div>
                                </Popover.Popup>
                            </Popover.Positioner>
                        </Popover.Portal>
                    </Popover.Root>

                    {/* Link */}
                    <Popover.Root
                        open={linkOpen}
                        onOpenChange={open => {
                            setLinkOpen(open);
                            if (open) setLinkUrl(editor?.getAttributes('link')?.href || '');
                        }}
                    >
                        <Popover.Trigger
                            className="oyiso-pe-btn"
                            disabled={!isVisual}
                            data-active={editor?.isActive('link') ? 'true' : undefined}
                            title="插入或编辑链接"
                            aria-label="插入或编辑链接"
                            onMouseDown={e => e.preventDefault()}
                        >
                            <Link2 size={15} strokeWidth={1.9} />
                        </Popover.Trigger>
                        <Popover.Portal>
                            <Popover.Positioner sideOffset={6} align="start" className="oyiso-pe-popover-pos">
                                <Popover.Popup className="oyiso-pe-input-popover">
                                    <form onSubmit={applyLink} className="oyiso-pe-inline-form">
                                        <input
                                            type="url"
                                            className="oyiso-pe-input"
                                            placeholder="https://example.com"
                                            value={linkUrl}
                                            onChange={e => setLinkUrl(e.target.value)}
                                            autoFocus
                                        />
                                        <button type="submit" className="oyiso-pe-action-btn is-primary">确定</button>
                                        {editor?.isActive('link') ? (
                                            <button
                                                type="button"
                                                className="oyiso-pe-action-btn"
                                                title="移除链接"
                                                aria-label="移除链接"
                                                onClick={() => {
                                                    editor.chain().focus().extendMarkRange('link').unsetLink().run();
                                                    setLinkOpen(false);
                                                }}
                                            >
                                                <Unlink size={14} />
                                            </button>
                                        ) : null}
                                    </form>
                                </Popover.Popup>
                            </Popover.Positioner>
                        </Popover.Portal>
                    </Popover.Root>
                </div>

                <span className="oyiso-pe-sep" aria-hidden="true" />

                {/* Lists & Alignment */}
                <div className="oyiso-pe-toolbar-group">
                    <ToolButton
                        title="无序列表"
                        disabled={!isVisual}
                        active={editor?.isActive('bulletList')}
                        onClick={() => editor?.chain().focus().toggleBulletList().run()}
                    >
                        <List size={15} strokeWidth={1.9} />
                    </ToolButton>
                    <ToolButton
                        title="有序列表"
                        disabled={!isVisual}
                        active={editor?.isActive('orderedList')}
                        onClick={() => editor?.chain().focus().toggleOrderedList().run()}
                    >
                        <ListOrdered size={15} strokeWidth={1.9} />
                    </ToolButton>
                    <ToolButton
                        title="左对齐"
                        disabled={!isVisual}
                        active={currentAlign === 'left'}
                        onClick={() => editor?.chain().focus().setTextAlign('left').run()}
                    >
                        <AlignLeft size={15} strokeWidth={1.9} />
                    </ToolButton>
                    <ToolButton
                        title="居中对齐"
                        disabled={!isVisual}
                        active={currentAlign === 'center'}
                        onClick={() => editor?.chain().focus().setTextAlign('center').run()}
                    >
                        <AlignCenter size={15} strokeWidth={1.9} />
                    </ToolButton>
                    <ToolButton
                        title="右对齐"
                        disabled={!isVisual}
                        active={currentAlign === 'right'}
                        onClick={() => editor?.chain().focus().setTextAlign('right').run()}
                    >
                        <AlignRight size={15} strokeWidth={1.9} />
                    </ToolButton>
                </div>

                <span className="oyiso-pe-sep" aria-hidden="true" />

                {/* Block inserts */}
                <div className="oyiso-pe-toolbar-group">
                    <Popover.Root open={imageUrlOpen} onOpenChange={setImageUrlOpen}>
                        <Popover.Trigger
                            className="oyiso-pe-btn"
                            disabled={!isVisual}
                            data-active={inImage ? 'true' : undefined}
                            title="插入图片（媒体库）"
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
                            <ImageIcon size={15} strokeWidth={1.9} />
                        </Popover.Trigger>
                        <Popover.Portal>
                            <Popover.Positioner sideOffset={6} align="start" className="oyiso-pe-popover-pos">
                                <Popover.Popup className="oyiso-pe-input-popover">
                                    <form onSubmit={applyImageUrl} className="oyiso-pe-inline-form">
                                        <input
                                            type="url"
                                            className="oyiso-pe-input"
                                            placeholder="输入图片地址 https://..."
                                            value={imageUrl}
                                            onChange={e => setImageUrl(e.target.value)}
                                            autoFocus
                                        />
                                        <button type="submit" className="oyiso-pe-action-btn is-primary">插入</button>
                                    </form>
                                </Popover.Popup>
                            </Popover.Positioner>
                        </Popover.Portal>
                    </Popover.Root>
                    <ToolButton
                        title="插入表格 (3×3)"
                        disabled={!isVisual}
                        active={inTable}
                        onClick={() => editor?.chain().focus().insertTable({ rows: 3, cols: 3, withHeaderRow: true }).run()}
                    >
                        <TableIcon size={15} strokeWidth={1.9} />
                    </ToolButton>
                    <ToolButton
                        title="引用块"
                        disabled={!isVisual}
                        active={editor?.isActive('blockquote')}
                        onClick={() => editor?.chain().focus().toggleBlockquote().run()}
                    >
                        <Quote size={15} strokeWidth={1.9} />
                    </ToolButton>
                    <ToolButton
                        title="代码块"
                        disabled={!isVisual}
                        active={inCodeBlock}
                        onClick={() => editor?.chain().focus().toggleCodeBlock().run()}
                    >
                        <Code2 size={15} strokeWidth={1.9} />
                    </ToolButton>
                    <ToolButton
                        title="分隔线"
                        disabled={!isVisual}
                        onClick={() => editor?.chain().focus().setHorizontalRule().run()}
                    >
                        <Minus size={15} strokeWidth={1.9} />
                    </ToolButton>
                </div>

                {/* Right utility bar */}
                <div className="oyiso-pe-toolbar-right">
                    <Popover.Root open={outlineOpen} onOpenChange={setOutlineOpen}>
                        <Popover.Trigger
                            className="oyiso-pe-btn"
                            disabled={!isVisual}
                            title="文章大纲"
                            aria-label="文章大纲"
                            onMouseDown={e => e.preventDefault()}
                        >
                            <ListTree size={15} strokeWidth={1.9} />
                        </Popover.Trigger>
                        <Popover.Portal>
                            <Popover.Positioner sideOffset={6} align="end" className="oyiso-pe-popover-pos">
                                <Popover.Popup className="oyiso-pe-outline-popover">
                                    <div className="oyiso-pe-outline-head">目录大纲</div>
                                    {outline.length === 0 ? (
                                        <div className="oyiso-pe-outline-empty">暂无标题，使用 H1–H4 自动生成大纲</div>
                                    ) : (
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
                                    )}
                                </Popover.Popup>
                            </Popover.Positioner>
                        </Popover.Portal>
                    </Popover.Root>

                    <div className="oyiso-pe-segmented" role="tablist" aria-label="编辑视图">
                        <button
                            type="button"
                            role="tab"
                            className="oyiso-pe-seg-btn"
                            aria-selected={mode === 'visual' ? 'true' : 'false'}
                            data-active={mode === 'visual' ? 'true' : undefined}
                            onClick={() => switchViewMode('visual')}
                        >
                            可视化
                        </button>
                        <button
                            type="button"
                            role="tab"
                            className="oyiso-pe-seg-btn"
                            aria-selected={mode === 'html' ? 'true' : 'false'}
                            data-active={mode === 'html' ? 'true' : undefined}
                            onClick={() => switchViewMode('html')}
                        >
                            HTML
                        </button>
                    </div>

                    <ToolButton
                        title={fullscreen ? '退出全屏 (Esc)' : '全屏专注'}
                        active={fullscreen}
                        onClick={() => setFullscreen(v => !v)}
                    >
                        {fullscreen ? <Minimize2 size={15} strokeWidth={1.9} /> : <Maximize2 size={15} strokeWidth={1.9} />}
                    </ToolButton>

                    {config.switchUrls ? (
                        <Popover.Root open={switchOpen} onOpenChange={setSwitchOpen}>
                            <Popover.Trigger
                                className="oyiso-pe-btn"
                                title="切换编辑器"
                                aria-label="切换编辑器"
                                onMouseDown={e => e.preventDefault()}
                            >
                                <ArrowLeftRight size={14.5} strokeWidth={1.9} />
                            </Popover.Trigger>
                            <Popover.Portal>
                                <Popover.Positioner sideOffset={6} align="end" className="oyiso-pe-popover-pos">
                                    <Popover.Popup className="oyiso-pe-menu oyiso-pe-menu--wide">
                                        <a href={config.switchUrls.block} className="oyiso-pe-menu-item">
                                            <span>临时切回区块编辑器</span>
                                        </a>
                                        <a href={config.switchUrls.classic} className="oyiso-pe-menu-item">
                                            <span>临时切回经典编辑器</span>
                                        </a>
                                        {config.settingsUrl ? (
                                            <>
                                                <div className="oyiso-pe-menu-divider" />
                                                <a href={config.settingsUrl} className="oyiso-pe-menu-item">
                                                    <span>默认编辑器设置</span>
                                                    <ExternalLink size={12.5} strokeWidth={1.9} />
                                                </a>
                                            </>
                                        ) : null}
                                    </Popover.Popup>
                                </Popover.Positioner>
                            </Popover.Portal>
                        </Popover.Root>
                    ) : null}
                </div>
            </div>

            {/* Complex Gutenberg Block Protection Notice */}
            {showComplexNotice ? (
                <div className="oyiso-pe-notice" role="status">
                    <TriangleAlert size={14} strokeWidth={2} aria-hidden="true" />
                    <span>检测到内容含区块编辑器专属模块，建议临时切回区块编辑器编辑以免丢失区块结构。</span>
                    {config.switchUrls?.block ? (
                        <a href={config.switchUrls.block} className="oyiso-pe-notice-link">切回区块编辑器</a>
                    ) : null}
                    <button
                        type="button"
                        className="oyiso-pe-notice-close"
                        aria-label="关闭提示"
                        onClick={() => setShowComplexNotice(false)}
                    >
                        <X size={13} />
                    </button>
                </div>
            ) : null}

            {/* Contextual Table Controls */}
            {inTable ? (
                <div className="oyiso-pe-context-bar" data-oyiso-pe-table-bar="">
                    <span className="oyiso-pe-context-title">
                        <TableIcon size={13} /> 表格
                    </span>
                    <button type="button" className="oyiso-pe-chip" onClick={() => editor.chain().focus().addRowBefore().run()}>
                        <Rows3 size={12.5} /> 前插行
                    </button>
                    <button type="button" className="oyiso-pe-chip" onClick={() => editor.chain().focus().addRowAfter().run()}>
                        <Plus size={12.5} /> 后插行
                    </button>
                    <button type="button" className="oyiso-pe-chip" onClick={() => editor.chain().focus().deleteRow().run()}>
                        删行
                    </button>
                    <span className="oyiso-pe-sep" aria-hidden="true" />
                    <button type="button" className="oyiso-pe-chip" onClick={() => editor.chain().focus().addColumnBefore().run()}>
                        <Columns3 size={12.5} /> 左插列
                    </button>
                    <button type="button" className="oyiso-pe-chip" onClick={() => editor.chain().focus().addColumnAfter().run()}>
                        <Plus size={12.5} /> 右插列
                    </button>
                    <button type="button" className="oyiso-pe-chip" onClick={() => editor.chain().focus().deleteColumn().run()}>
                        删列
                    </button>
                    <span className="oyiso-pe-sep" aria-hidden="true" />
                    <button type="button" className="oyiso-pe-chip" onClick={() => editor.chain().focus().toggleHeaderRow().run()}>
                        表头行
                    </button>
                    <button type="button" className="oyiso-pe-chip is-danger" onClick={() => editor.chain().focus().deleteTable().run()}>
                        <Trash2 size={12.5} /> 删表
                    </button>
                </div>
            ) : null}

            {/* Contextual Image Controls */}
            {inImage ? (
                <div className="oyiso-pe-context-bar" data-oyiso-pe-image-bar="">
                    <span className="oyiso-pe-context-title">
                        <ImageIcon size={13} /> 图片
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
                            onClick={() => editor.chain().focus().updateImageAttrs({ align: opt.value }).run()}
                        >
                            {opt.label}
                        </button>
                    ))}
                    <span className="oyiso-pe-sep" aria-hidden="true" />
                    <input
                        type="text"
                        className="oyiso-pe-alt-input"
                        placeholder="图片替代文本 (Alt)"
                        value={imageAltDraft}
                        onChange={e => {
                            setImageAltDraft(e.target.value);
                            editor.commands.updateImageAttrs({ alt: e.target.value });
                        }}
                    />
                    <button type="button" className="oyiso-pe-chip" onClick={() => openMediaLibrary(true)}>
                        替换
                    </button>
                    <button type="button" className="oyiso-pe-chip is-danger" onClick={() => editor.chain().focus().deleteSelection().run()}>
                        <Trash2 size={12.5} /> 删除
                    </button>
                </div>
            ) : null}

            {/* Contextual Code Block Language Bar */}
            {inCodeBlock ? (
                <div className="oyiso-pe-context-bar" data-oyiso-pe-code-bar="">
                    <span className="oyiso-pe-context-title">
                        <Code2 size={13} /> 代码块语言
                    </span>
                    <select
                        className="oyiso-pe-lang-select"
                        aria-label="代码块语言"
                        value={currentCodeLang}
                        onChange={e => editor.chain().focus().updateAttributes('codeBlock', { language: e.target.value || null }).run()}
                    >
                        {CODE_LANGUAGES.map(lang => (
                            <option key={lang.label} value={lang.value}>{lang.label}</option>
                        ))}
                    </select>
                </div>
            ) : null}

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
                            setHtmlSource(e.target.value);
                            writeToTextarea(e.target.value, true);
                        }}
                    />
                )}
            </div>

            {/* Floating Selection Bubble Toolbar */}
            {isVisual && bubbleState && !slashState ? (
                <div
                    className="oyiso-pe-bubble"
                    style={{ top: `${bubbleState.top}px`, left: `${bubbleState.left}px` }}
                    role="toolbar"
                    aria-label="选区格式工具栏"
                >
                    <button
                        type="button"
                        className="oyiso-pe-bubble-btn"
                        data-active={editor?.isActive('bold') ? 'true' : undefined}
                        title="粗体"
                        onMouseDown={e => e.preventDefault()}
                        onClick={() => editor?.chain().focus().toggleBold().run()}
                    >
                        <Bold size={13.5} strokeWidth={2.2} />
                    </button>
                    <button
                        type="button"
                        className="oyiso-pe-bubble-btn"
                        data-active={editor?.isActive('italic') ? 'true' : undefined}
                        title="斜体"
                        onMouseDown={e => e.preventDefault()}
                        onClick={() => editor?.chain().focus().toggleItalic().run()}
                    >
                        <Italic size={13.5} strokeWidth={2} />
                    </button>
                    <button
                        type="button"
                        className="oyiso-pe-bubble-btn"
                        data-active={editor?.isActive('underline') ? 'true' : undefined}
                        title="下划线"
                        onMouseDown={e => e.preventDefault()}
                        onClick={() => editor?.chain().focus().toggleUnderline().run()}
                    >
                        <Underline size={13.5} strokeWidth={2} />
                    </button>
                    <button
                        type="button"
                        className="oyiso-pe-bubble-btn"
                        data-active={editor?.isActive('strike') ? 'true' : undefined}
                        title="删除线"
                        onMouseDown={e => e.preventDefault()}
                        onClick={() => editor?.chain().focus().toggleStrike().run()}
                    >
                        <Strikethrough size={13.5} strokeWidth={2} />
                    </button>
                    <button
                        type="button"
                        className="oyiso-pe-bubble-btn"
                        data-active={editor?.isActive('code') ? 'true' : undefined}
                        title="行内代码"
                        onMouseDown={e => e.preventDefault()}
                        onClick={() => editor?.chain().focus().toggleCode().run()}
                    >
                        <Code size={13.5} strokeWidth={2} />
                    </button>
                    <button
                        type="button"
                        className="oyiso-pe-bubble-btn"
                        data-active={editor?.isActive('highlight') ? 'true' : undefined}
                        title="高亮"
                        onMouseDown={e => e.preventDefault()}
                        onClick={() => editor?.chain().focus().toggleHighlight('#fef08a').run()}
                    >
                        <Highlighter size={13.5} strokeWidth={2} />
                    </button>
                    <button
                        type="button"
                        className="oyiso-pe-bubble-btn"
                        data-active={editor?.isActive('link') ? 'true' : undefined}
                        title="链接"
                        onMouseDown={e => e.preventDefault()}
                        onClick={() => {
                            setLinkUrl(editor?.getAttributes('link')?.href || '');
                            setLinkOpen(true);
                        }}
                    >
                        <Link2 size={13.5} strokeWidth={2} />
                    </button>
                </div>
            ) : null}

            {/* Floating Slash Command Menu */}
            {isVisual && slashState && filteredSlash.length > 0 ? (
                <div
                    className="oyiso-pe-slash-menu"
                    style={{ top: `${slashState.top}px`, left: `${slashState.left}px` }}
                    role="listbox"
                    aria-label="快捷插入菜单"
                    data-oyiso-pe-slash-menu=""
                >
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
            ) : null}

            {/* Status Bar */}
            <div className="oyiso-pe-status">
                <div className="oyiso-pe-status-left">
                    <span>{stats.words} 字</span>
                    {stats.minutes > 0 ? <span>约 {stats.minutes} 分钟阅读</span> : null}
                    {uploading ? (
                        <span className="oyiso-pe-status-uploading">
                            <LoaderCircle size={12.5} className="oyiso-pe-spin" /> 正在上传图片…
                        </span>
                    ) : null}
                    {uploadError ? <span className="oyiso-pe-status-error">{uploadError}</span> : null}
                </div>
                <div className="oyiso-pe-status-right">
                    <span>输入 <code>/</code> 插入块 · 支持 Markdown 与粘贴传图</span>
                </div>
            </div>
        </div>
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
