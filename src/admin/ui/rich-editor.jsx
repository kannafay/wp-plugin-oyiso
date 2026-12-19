import { useCallback, useEffect, useMemo, useRef, useState } from '@wordpress/element';
import { Popover } from '@base-ui/react/popover';
import { EditorContent, Extension, Node, useEditor } from '@tiptap/react';
import { Plugin, PluginKey } from '@tiptap/pm/state';
import { Decoration, DecorationSet } from '@tiptap/pm/view';
import StarterKit from '@tiptap/starter-kit';
import {
    Bold,
    Code,
    Code2,
    Italic,
    Link2,
    List,
    ListOrdered,
    Quote,
    Redo2,
    Strikethrough,
    Underline,
    Undo2,
    Unlink,
} from 'lucide-react';
import { SettingsButton, SettingsInput, SettingsSegmentedControl, SettingsTooltip } from './form-controls';

function normalizeEditorHtml(html) {
    if (typeof html !== 'string') return '';
    const trimmed = html.trim();
    if (!trimmed || trimmed === '<p></p>' || trimmed === '<p><br></p>') return '';
    return trimmed;
}

function normalizeLinkUrl(raw) {
    const value = String(raw || '').trim();
    if (!value) return '';
    if (/^(?:https?:|mailto:|tel:|\/|#)/i.test(value)) return value;
    return 'https://' + value;
}

function parseEditorHeight(height) {
    if (typeof height === 'number' && Number.isFinite(height) && height >= 100) return height;
    const match = String(height || '').match(/(\d+)/);
    const parsed = match ? Number(match[1]) : 180;
    return Number.isFinite(parsed) && parsed >= 100 ? parsed : 180;
}

export function resolveFieldTokens(field) {
    const raw = [];
    if (Array.isArray(field?.tokens)) raw.push(...field.tokens);
    if (field?.variables && typeof field.variables === 'object') {
        raw.push(...Object.keys(field.variables));
    }
    return [...new Set(raw.map(item => String(item ?? '').trim()).filter(Boolean))]
        .sort((a, b) => b.length - a.length);
}

function singleLineDoc(str) {
    const normalized = String(str ?? '').replace(/[\r\n]+/g, ' ');
    return {
        type: 'doc',
        content: [
            normalized
                ? { type: 'paragraph', content: [{ type: 'text', text: normalized }] }
                : { type: 'paragraph' },
        ],
    };
}

function readSingleLineText(editor) {
    if (!editor || editor.isDestroyed) return '';
    return editor.getText({ blockSeparator: ' ' }).replace(/[\r\n]+/g, ' ');
}

const SingleLineDocument = Node.create({
    name: 'doc',
    topNode: true,
    content: 'paragraph',
});

function createSingleLineBehaviorExtension() {
    return Extension.create({
        name: 'oyisoSingleLine',
        priority: 1000,
        addKeyboardShortcuts() {
            return {
                Enter: () => true,
                'Shift-Enter': () => true,
                'Mod-Enter': () => true,
            };
        },
        addProseMirrorPlugins() {
            return [
                new Plugin({
                    key: new PluginKey('oyisoSingleLine'),
                    props: {
                        handleKeyDown(_view, event) {
                            if (event.key === 'Enter') {
                                event.preventDefault();
                                return true;
                            }
                            return false;
                        },
                        handleDOMEvents: {
                            beforeinput(_view, event) {
                                if (event.inputType === 'insertParagraph' || event.inputType === 'insertLineBreak') {
                                    event.preventDefault();
                                    return true;
                                }
                                return false;
                            },
                        },
                        handlePaste(view, event) {
                            const plain = event.clipboardData?.getData('text/plain');
                            if (typeof plain !== 'string') return false;
                            event.preventDefault();
                            const flattened = plain.replace(/[\r\n]+/g, ' ');
                            view.dispatch(view.state.tr.insertText(flattened));
                            return true;
                        },
                    },
                }),
            ];
        },
    });
}

function createTokenHighlightExtension(tokens) {
    if (!tokens.length) return null;
    const escaped = tokens.map(token => token.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'));
    const regex = new RegExp(escaped.join('|'), 'g');
    const pluginKey = new PluginKey('oyisoTokenHighlight');

    const buildDecorations = doc => {
        const decorations = [];
        doc.descendants((node, pos) => {
            if (!node.isText || !node.text) return;
            regex.lastIndex = 0;
            let match;
            while ((match = regex.exec(node.text)) !== null) {
                const start = pos + match.index;
                decorations.push(
                    Decoration.inline(start, start + match[0].length, {
                        class: 'oyiso-token-mark',
                        'data-oyiso-token': match[0],
                    })
                );
            }
        });
        return DecorationSet.create(doc, decorations);
    };

    return Extension.create({
        name: 'oyisoTokenHighlight',
        addProseMirrorPlugins() {
            return [
                new Plugin({
                    key: pluginKey,
                    state: {
                        init: (_, state) => buildDecorations(state.doc),
                        apply: (tr, old) => (tr.docChanged ? buildDecorations(tr.doc) : old),
                    },
                    props: {
                        decorations(state) {
                            return pluginKey.getState(state);
                        },
                    },
                }),
            ];
        },
    });
}

function ToolbarButton({ active, disabled, label, onClick, children }) {
    return (
        <SettingsTooltip content={label}>
            <button
                type="button"
                className="oyiso-rich-editor-btn"
                aria-label={label}
                aria-pressed={active ? 'true' : 'false'}
                data-active={active ? 'true' : undefined}
                disabled={disabled}
                onMouseDown={event => event.preventDefault()}
                onClick={onClick}
            >
                {children}
            </button>
        </SettingsTooltip>
    );
}

export function RichEditor({ field, revertEpoch = 0 }) {
    const initialHtml = typeof field.value === 'string' ? field.value : '';
    const [mode, setMode] = useState('visual');
    const [html, setHtml] = useState(initialHtml);
    const [, setSelectionTick] = useState(0);
    const [linkOpen, setLinkOpen] = useState(false);
    const [linkUrl, setLinkUrl] = useState('');

    const hiddenRef = useRef(null);
    const lastCommittedRef = useRef(initialHtml);
    const baselineRef = useRef(initialHtml);
    const lastRevertRef = useRef(revertEpoch);
    const minHeight = parseEditorHeight(field.height);
    const tokensKey = resolveFieldTokens(field).join('\0');
    const extensions = useMemo(() => {
        const list = [
            StarterKit.configure({
                heading: false,
                codeBlock: false,
                horizontalRule: false,
                link: {
                    openOnClick: false,
                    autolink: true,
                    HTMLAttributes: {
                        rel: 'noopener noreferrer',
                    },
                },
            }),
        ];
        const tokens = tokensKey ? tokensKey.split('\0') : [];
        const tokenExtension = createTokenHighlightExtension(tokens);
        if (tokenExtension) list.push(tokenExtension);
        return list;
    }, [tokensKey]);

    // Keep hidden textarea synced synchronously during render on baseline/revert changes
    // so parent formSnapshot() reads the exact restored HTML before paint.
    if (baselineRef.current !== initialHtml || lastRevertRef.current !== revertEpoch) {
        baselineRef.current = initialHtml;
        lastRevertRef.current = revertEpoch;
        if (lastCommittedRef.current !== initialHtml) {
            lastCommittedRef.current = initialHtml;
            if (html !== initialHtml) setHtml(initialHtml);
        }
    }

    const notifyForm = useCallback(() => {
        const node = hiddenRef.current;
        if (!node) return;
        node.dispatchEvent(new Event('input', { bubbles: true }));
        node.dispatchEvent(new Event('change', { bubbles: true }));
    }, []);

    const editor = useEditor({
        extensions,
        content: initialHtml,
        immediatelyRender: false,
        editorProps: {
            attributes: {
                class: 'oyiso-rich-editor-prosemirror',
                'aria-labelledby': field.key + '-label',
            },
        },
        onUpdate({ editor: instance }) {
            const next = normalizeEditorHtml(instance.getHTML());
            if (next === lastCommittedRef.current) return;
            lastCommittedRef.current = next;
            setHtml(next);
            queueMicrotask(notifyForm);
        },
        onSelectionUpdate() {
            setSelectionTick(tick => tick + 1);
        },
        onTransaction() {
            setSelectionTick(tick => tick + 1);
        },
    });

    // Sync ProseMirror view whenever baseline value or revertEpoch changes.
    useEffect(() => {
        if (!editor || editor.isDestroyed) return;
        const current = normalizeEditorHtml(editor.getHTML());
        if (current !== initialHtml) {
            editor.commands.setContent(initialHtml, { emitUpdate: false });
        }
    }, [editor, initialHtml, revertEpoch]);

    function switchMode(nextMode) {
        if (nextMode === mode) return;
        if (nextMode === 'visual' && editor && !editor.isDestroyed) {
            editor.commands.setContent(html, { emitUpdate: false });
        } else if (nextMode === 'html' && editor && !editor.isDestroyed) {
            const current = normalizeEditorHtml(editor.getHTML());
            lastCommittedRef.current = current;
            setHtml(current);
        }
        setLinkOpen(false);
        setMode(nextMode);
    }

    function handleHtmlChange(event) {
        const next = event.target.value;
        lastCommittedRef.current = next;
        setHtml(next);
        queueMicrotask(notifyForm);
    }

    function handleLinkOpenChange(nextOpen) {
        if (nextOpen && editor) {
            setLinkUrl(String(editor.getAttributes('link')?.href || ''));
        }
        setLinkOpen(nextOpen);
    }

    function applyLink(event) {
        event?.preventDefault?.();
        if (!editor) return;
        const normalized = normalizeLinkUrl(linkUrl);
        if (!normalized) {
            editor.chain().focus().extendMarkRange('link').unsetLink().run();
        } else {
            editor.chain().focus().extendMarkRange('link').setLink({ href: normalized }).run();
        }
        setLinkOpen(false);
    }

    function removeLink() {
        if (!editor) return;
        editor.chain().focus().extendMarkRange('link').unsetLink().run();
        setLinkOpen(false);
    }

    const isHtml = mode === 'html';
    const hasLink = !!editor?.isActive('link');
    const lastPopoverHasLinkRef = useRef(false);
    if (linkOpen) lastPopoverHasLinkRef.current = hasLink;
    const showRemoveLink = linkOpen ? hasLink : lastPopoverHasLinkRef.current;

    return (
        <div className="oyiso-rich-editor" data-mode={mode}>
            <textarea
                ref={hiddenRef}
                id={field.key}
                name={field.name}
                value={html}
                readOnly
                hidden
                aria-hidden="true"
                tabIndex={-1}
            />
            <div className="oyiso-rich-editor-toolbar" role="toolbar" aria-label="富文本格式工具栏">
                <div className="oyiso-rich-editor-tools">
                    <ToolbarButton
                        label="加粗"
                        active={!isHtml && !!editor?.isActive('bold')}
                        disabled={isHtml || !editor}
                        onClick={() => editor?.chain().focus().toggleBold().run()}
                    >
                        <Bold size={14} strokeWidth={2.2} aria-hidden="true" />
                    </ToolbarButton>
                    <ToolbarButton
                        label="斜体"
                        active={!isHtml && !!editor?.isActive('italic')}
                        disabled={isHtml || !editor}
                        onClick={() => editor?.chain().focus().toggleItalic().run()}
                    >
                        <Italic size={14} strokeWidth={2} aria-hidden="true" />
                    </ToolbarButton>
                    <ToolbarButton
                        label="下划线"
                        active={!isHtml && !!editor?.isActive('underline')}
                        disabled={isHtml || !editor}
                        onClick={() => editor?.chain().focus().toggleUnderline().run()}
                    >
                        <Underline size={14} strokeWidth={2} aria-hidden="true" />
                    </ToolbarButton>
                    <ToolbarButton
                        label="删除线"
                        active={!isHtml && !!editor?.isActive('strike')}
                        disabled={isHtml || !editor}
                        onClick={() => editor?.chain().focus().toggleStrike().run()}
                    >
                        <Strikethrough size={14} strokeWidth={2} aria-hidden="true" />
                    </ToolbarButton>

                    <span className="oyiso-rich-editor-sep" aria-hidden="true" />

                    <Popover.Root open={linkOpen} onOpenChange={handleLinkOpenChange}>
                        <SettingsTooltip content="链接">
                            <Popover.Trigger
                                type="button"
                                className="oyiso-rich-editor-btn"
                                aria-label="插入或编辑链接"
                                aria-pressed={!isHtml && hasLink ? 'true' : 'false'}
                                data-active={!isHtml && hasLink ? 'true' : undefined}
                                disabled={isHtml || !editor}
                                onMouseDown={event => event.preventDefault()}
                            >
                                <Link2 size={14} strokeWidth={2} aria-hidden="true" />
                            </Popover.Trigger>
                        </SettingsTooltip>
                        <Popover.Portal>
                            <Popover.Positioner className="oyiso-settings-popup-positioner" align="start" sideOffset={6} collisionPadding={12}>
                                <Popover.Popup className="oyiso-rich-editor-link-popover" aria-label="设置链接地址">
                                    <div className="oyiso-rich-editor-link-row">
                                        <SettingsInput
                                            type="url"
                                            className="oyiso-rich-editor-link-input"
                                            placeholder="https://example.com"
                                            value={linkUrl}
                                            onChange={event => setLinkUrl(event.target.value)}
                                            onKeyDown={event => {
                                                if (event.key === 'Enter') applyLink(event);
                                            }}
                                        />
                                        <SettingsButton variant="primary" size="sm" onClick={applyLink}>
                                            应用
                                        </SettingsButton>
                                        {showRemoveLink ? (
                                            <SettingsTooltip content="移除链接">
                                                <button
                                                    type="button"
                                                    className="oyiso-rich-editor-btn oyiso-rich-editor-btn--danger"
                                                    aria-label="移除链接"
                                                    onClick={removeLink}
                                                >
                                                    <Unlink size={14} strokeWidth={2} aria-hidden="true" />
                                                </button>
                                            </SettingsTooltip>
                                        ) : null}
                                    </div>
                                </Popover.Popup>
                            </Popover.Positioner>
                        </Popover.Portal>
                    </Popover.Root>

                    <ToolbarButton
                        label="无序列表"
                        active={!isHtml && !!editor?.isActive('bulletList')}
                        disabled={isHtml || !editor}
                        onClick={() => editor?.chain().focus().toggleBulletList().run()}
                    >
                        <List size={14} strokeWidth={2} aria-hidden="true" />
                    </ToolbarButton>
                    <ToolbarButton
                        label="有序列表"
                        active={!isHtml && !!editor?.isActive('orderedList')}
                        disabled={isHtml || !editor}
                        onClick={() => editor?.chain().focus().toggleOrderedList().run()}
                    >
                        <ListOrdered size={14} strokeWidth={2} aria-hidden="true" />
                    </ToolbarButton>
                    <ToolbarButton
                        label="引用"
                        active={!isHtml && !!editor?.isActive('blockquote')}
                        disabled={isHtml || !editor}
                        onClick={() => editor?.chain().focus().toggleBlockquote().run()}
                    >
                        <Quote size={14} strokeWidth={2} aria-hidden="true" />
                    </ToolbarButton>
                    <ToolbarButton
                        label="行内代码"
                        active={!isHtml && !!editor?.isActive('code')}
                        disabled={isHtml || !editor}
                        onClick={() => editor?.chain().focus().toggleCode().run()}
                    >
                        <Code size={14} strokeWidth={2} aria-hidden="true" />
                    </ToolbarButton>

                    <span className="oyiso-rich-editor-sep" aria-hidden="true" />

                    <ToolbarButton
                        label="撤销"
                        disabled={isHtml || !editor?.can().undo()}
                        onClick={() => editor?.chain().focus().undo().run()}
                    >
                        <Undo2 size={14} strokeWidth={2} aria-hidden="true" />
                    </ToolbarButton>
                    <ToolbarButton
                        label="重做"
                        disabled={isHtml || !editor?.can().redo()}
                        onClick={() => editor?.chain().focus().redo().run()}
                    >
                        <Redo2 size={14} strokeWidth={2} aria-hidden="true" />
                    </ToolbarButton>
                </div>

                <SettingsSegmentedControl
                    className="oyiso-rich-editor-mode"
                    ariaLabel="编辑模式"
                    size="sm"
                    value={mode}
                    onValueChange={switchMode}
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
            </div>

            <div className="oyiso-rich-editor-surface" style={{ '--oyiso-rich-editor-min-height': `${minHeight}px` }}>
                {isHtml ? (
                    <textarea
                        className="oyiso-rich-editor-source"
                        value={html}
                        aria-label="HTML 源码"
                        spellCheck={false}
                        onChange={handleHtmlChange}
                    />
                ) : (
                    <EditorContent editor={editor} className="oyiso-rich-editor-content" />
                )}
            </div>
        </div>
    );
}

export function TokenTextInput({ field, props, tokens, revertEpoch = 0 }) {
    const initial = field.value === true
        ? '1'
        : (typeof field.value === 'string' || typeof field.value === 'number' ? String(field.value) : '');
    const [value, setValue] = useState(initial);
    const inputRef = useRef(null);
    const lastCommittedRef = useRef(initial);
    const baselineRef = useRef(initial);
    const lastRevertRef = useRef(revertEpoch);
    const syncingFromEditorRef = useRef(false);

    if (baselineRef.current !== initial || lastRevertRef.current !== revertEpoch) {
        baselineRef.current = initial;
        lastRevertRef.current = revertEpoch;
        if (lastCommittedRef.current !== initial) {
            lastCommittedRef.current = initial;
            if (value !== initial) setValue(initial);
        }
    }

    const tokensKey = (Array.isArray(tokens) ? tokens : resolveFieldTokens(field)).join('\0');
    const extensions = useMemo(() => {
        const list = [
            SingleLineDocument,
            StarterKit.configure({
                document: false,
                blockquote: false,
                bold: false,
                bulletList: false,
                code: false,
                codeBlock: false,
                dropcursor: false,
                gapcursor: false,
                hardBreak: false,
                heading: false,
                horizontalRule: false,
                italic: false,
                link: false,
                listItem: false,
                listKeymap: false,
                orderedList: false,
                strike: false,
                trailingNode: false,
                underline: false,
            }),
            createSingleLineBehaviorExtension(),
        ];
        const tokenList = tokensKey ? tokensKey.split('\0') : [];
        const tokenExtension = createTokenHighlightExtension(tokenList);
        if (tokenExtension) list.push(tokenExtension);
        return list;
    }, [tokensKey]);

    const writeHiddenInput = useCallback((next, dispatch = true) => {
        const input = inputRef.current;
        if (!input) return;
        const proto = window.HTMLInputElement?.prototype;
        const setter = proto ? Object.getOwnPropertyDescriptor(proto, 'value')?.set : null;
        syncingFromEditorRef.current = true;
        try {
            if (setter) setter.call(input, next);
            else input.value = next;
            if (dispatch) {
                input.dispatchEvent(new Event('input', { bubbles: true }));
                input.dispatchEvent(new Event('change', { bubbles: true }));
            }
        } finally {
            syncingFromEditorRef.current = false;
        }
    }, []);

    const editor = useEditor({
        extensions,
        content: singleLineDoc(initial),
        editable: !props.disabled,
        immediatelyRender: false,
        editorProps: {
            attributes: {
                class: 'oyiso-token-input-prosemirror',
                role: 'textbox',
                'aria-multiline': 'false',
                ...(props['aria-labelledby'] ? { 'aria-labelledby': props['aria-labelledby'] } : {}),
                ...(props['aria-describedby'] ? { 'aria-describedby': props['aria-describedby'] } : {}),
                ...(props.disabled ? { 'aria-disabled': 'true' } : {}),
            },
        },
        onUpdate({ editor: instance }) {
            const next = readSingleLineText(instance);
            if (next === lastCommittedRef.current) return;
            lastCommittedRef.current = next;
            setValue(next);
            queueMicrotask(() => writeHiddenInput(next, true));
        },
    });

    useEffect(() => {
        if (!editor || editor.isDestroyed) return;
        editor.setEditable(!props.disabled);
    }, [editor, props.disabled]);

    useEffect(() => {
        if (!editor || editor.isDestroyed) return;
        if (readSingleLineText(editor) !== initial) {
            editor.commands.setContent(singleLineDoc(initial), { emitUpdate: false });
        }
        if (inputRef.current && inputRef.current.value !== initial) {
            writeHiddenInput(initial, false);
        }
    }, [editor, initial, revertEpoch, writeHiddenInput]);

    useEffect(() => {
        const input = inputRef.current;
        if (!input) return undefined;
        const syncFromInput = () => {
            if (syncingFromEditorRef.current) return;
            const next = String(input.value ?? '').replace(/[\r\n]+/g, ' ');
            lastCommittedRef.current = next;
            setValue(next);
            if (editor && !editor.isDestroyed && readSingleLineText(editor) !== next) {
                editor.commands.setContent(singleLineDoc(next), { emitUpdate: false });
            }
        };
        const onReset = () => window.requestAnimationFrame(syncFromInput);
        const form = input.form;
        input.__oyisoInsertToken = token => {
            if (!editor || editor.isDestroyed || props.disabled || !editor.isFocused) return false;
            editor.chain().focus().insertContent({ type: 'text', text: String(token ?? '') }).run();
            return true;
        };
        input.addEventListener('input', syncFromInput);
        input.addEventListener('change', syncFromInput);
        form?.addEventListener('reset', onReset);
        return () => {
            delete input.__oyisoInsertToken;
            input.removeEventListener('input', syncFromInput);
            input.removeEventListener('change', syncFromInput);
            form?.removeEventListener('reset', onReset);
        };
    }, [editor, props.disabled]);

    function handleShellMouseDown(event) {
        if (props.disabled || !editor || editor.isDestroyed) return;
        if (event.target.closest?.('.oyiso-token-input-prosemirror')) return;
        event.preventDefault();
        editor.commands.focus('end');
    }

    return (
        <span className="oyiso-setting-input">
            <span
                className="oyiso-token-input"
                data-empty={!value ? 'true' : undefined}
                data-disabled={props.disabled ? 'true' : undefined}
                onMouseDown={handleShellMouseDown}
            >
                <input
                    ref={inputRef}
                    id={props.id}
                    name={props.name}
                    type="text"
                    className="oyiso-token-input-sync"
                    defaultValue={initial}
                    disabled={props.disabled}
                    tabIndex={-1}
                    aria-hidden="true"
                />
                {!value && props.placeholder ? (
                    <span className="oyiso-token-input-placeholder" aria-hidden="true">{props.placeholder}</span>
                ) : null}
                <EditorContent editor={editor} className="oyiso-token-input-content" />
            </span>
            {field.unit ? <span className="oyiso-setting-unit">{field.unit}</span> : null}
        </span>
    );
}
