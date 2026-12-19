import { createRoot, flushSync, useEffect, useLayoutEffect, useRef, useState } from '@wordpress/element';
import { ArrowUpRight, Check, Copy, Pencil, RotateCw, SquarePen } from 'lucide-react';
import { MessageAttachments } from './composer';
import { AgentTooltip, AgentTooltipProvider } from './panel-layout';

const actions = {
    copy: ['复制消息', Copy],
    edit: ['编辑消息', Pencil],
    regenerate: ['重新回答', RotateCw],
};

function syncUpdate(fn) {
    try {
        flushSync(fn);
    } catch {
        fn();
    }
}

function LinkedText({ text }) {
    if (!text) return null;
    const pattern = /\[([^\]\n]+)\]\((https?:\/\/[^\s)]+)\)|(https?:\/\/[^\s<>]+)/g;
    const parts = [];
    let start = 0;
    let index = 0;
    for (const match of text.matchAll(pattern)) {
        if (match.index > start) parts.push(text.slice(start, match.index));
        parts.push(
            <a key={index++} href={match[2] || match[3]} target="_blank" rel="noopener noreferrer">
                {match[1] || match[3]}
            </a>
        );
        start = match.index + match[0].length;
    }
    if (start < text.length) parts.push(text.slice(start));
    return parts;
}

function handleProgressToggle(event) {
    const details = event.currentTarget;
    if (!details.open) return;
    const scroll = details.closest('.oyiso-agent-scroll');
    if (!scroll) return;
    const adjust = () => {
        if (!details.isConnected || !details.open) return;
        const scrollRect = scroll.getBoundingClientRect();
        const detailsRect = details.getBoundingClientRect();
        if (detailsRect.height <= 0 && scrollRect.height <= 0) return;
        const composer = details.closest('#oyiso-agent-chat')?.querySelector('.oyiso-agent-composer');
        const composerHeight = composer ? Math.ceil(composer.getBoundingClientRect().height || composer.offsetHeight || 0) : 0;
        const overflow = detailsRect.bottom - (scrollRect.bottom - composerHeight) + 16;
        if (overflow > 0) {
            const maxShift = Math.max(0, detailsRect.top - scrollRect.top - 12);
            scroll.scrollTop += Math.min(overflow, maxShift);
        }
    };
    adjust();
    const afterSyncTop = scroll.scrollTop;
    requestAnimationFrame(() => {
        if (scroll.scrollTop !== afterSyncTop) return;
        adjust();
    });
}

const PROGRESS_EASING = 'cubic-bezier(0.32, 0.72, 0, 1)';

function ExecutionProgress({ record, isLatest, liveStatus }) {
    const detailsRef = useRef(null);
    const clipRef = useRef(null);
    const animRef = useRef(null);
    const wasOpenRef = useRef(false);

    useEffect(() => () => {
        if (animRef.current) {
            animRef.current.cancel();
            animRef.current = null;
        }
    }, []);

    if (!record) return null;
    const waiting = isLatest && !!liveStatus?.waiting;
    const statusCode = isLatest && liveStatus?.statusCode ? liveStatus.statusCode : (record.status || 'idle');
    const stateLabel = isLatest && liveStatus?.stateLabel ? liveStatus.stateLabel : (record.stateLabel || '');
    const events = record.events || [];
    const showEmpty = !events.length && !record.hideEmpty;

    const handleSummaryMouseDown = event => {
        if (event.detail > 1) event.preventDefault();
    };

    const handleSummaryKeyDown = event => {
        if (waiting && (event.key === 'Enter' || event.key === ' ')) {
            event.preventDefault();
        }
    };

    const handleSummaryClick = event => {
        if (waiting) {
            event.preventDefault();
            return;
        }
        const details = detailsRef.current;
        const clip = clipRef.current;
        if (!details || !clip || typeof clip.animate !== 'function') return;
        if (window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) return;

        event.preventDefault();
        const wasClosing = details.hasAttribute('data-closing');
        const currentlyOpen = details.open && !wasClosing;
        const liveHeight = animRef.current ? clip.getBoundingClientRect().height : null;
        if (animRef.current) {
            animRef.current.cancel();
            animRef.current = null;
        }

        if (!currentlyOpen) {
            delete details.dataset.closing;
            details.open = true;
            const startHeight = liveHeight !== null ? liveHeight : 0;
            const endHeight = clip.scrollHeight;
            if (Math.abs(endHeight - startHeight) <= 0.5) return;
            const startOpacity = endHeight > 0 ? Math.min(1, startHeight / endHeight) : 0;
            const anim = clip.animate(
                [
                    { height: `${startHeight}px`, opacity: startOpacity },
                    { height: `${endHeight}px`, opacity: 1 },
                ],
                { duration: 220, easing: PROGRESS_EASING }
            );
            animRef.current = anim;
            const done = () => {
                if (animRef.current === anim) animRef.current = null;
            };
            anim.addEventListener('finish', done, { once: true });
            anim.addEventListener('cancel', done, { once: true });
        } else {
            const startHeight = liveHeight !== null ? liveHeight : clip.getBoundingClientRect().height;
            if (startHeight <= 0.5) {
                delete details.dataset.closing;
                details.open = false;
                return;
            }
            details.dataset.closing = '';
            const anim = clip.animate(
                [
                    { height: `${startHeight}px`, opacity: 1 },
                    { height: '0px', opacity: 0 },
                ],
                { duration: 180, easing: PROGRESS_EASING }
            );
            animRef.current = anim;
            anim.addEventListener('finish', () => {
                if (animRef.current !== anim) return;
                animRef.current = null;
                delete details.dataset.closing;
                details.open = false;
            }, { once: true });
            anim.addEventListener('cancel', () => {
                if (animRef.current === anim) animRef.current = null;
            }, { once: true });
        }
    };

    return (
        <details
            ref={detailsRef}
            className="oyiso-agent-progress"
            data-execution-index={record.index !== undefined ? String(record.index) : undefined}
            data-status={statusCode}
            data-waiting={waiting ? '' : undefined}
            hidden={!!record.hidden}
            onToggle={event => {
                const isOpen = !!event.currentTarget.open;
                const justOpened = isOpen && !wasOpenRef.current;
                wasOpenRef.current = isOpen;
                if (justOpened) handleProgressToggle(event, isLatest);
            }}
        >
            <summary
                tabIndex={waiting ? -1 : undefined}
                onMouseDown={handleSummaryMouseDown}
                onKeyDown={handleSummaryKeyDown}
                onClick={handleSummaryClick}
            >
                <span className="oyiso-agent-progress-title" hidden={waiting}>执行过程</span>
                <span
                    className="oyiso-agent-progress-state"
                    data-agent-status={isLatest ? '' : undefined}
                    hidden={waiting}
                >
                    {stateLabel}
                </span>
                {isLatest ? (
                    <span
                        className="oyiso-agent-response-status"
                        data-agent-response-status=""
                        role="status"
                        aria-live="polite"
                        hidden={!waiting}
                    >
                        <span className="oyiso-agent-response-dot" aria-hidden="true" />
                        <span data-agent-response-label="">{liveStatus?.responseLabel || '正在准备回复…'}</span>
                    </span>
                ) : null}
            </summary>
            <div ref={clipRef} className="oyiso-agent-progress-clip">
                <div className="oyiso-agent-progress-body">
                    <p className="description oyiso-agent-progress-usage" data-agent-usage={isLatest ? '' : undefined}>
                        {record.usage || ''}
                    </p>
                    <ol className="oyiso-agent-progress-events" data-agent-events={isLatest ? '' : undefined}>
                        {events.length ? events.map((event, index) => (
                            <li key={index} className={`is-${event.type || 'info'}`}>
                                <span>{event.label || ''}</span>
                                {event.detail ? <small><LinkedText text={event.detail} /></small> : null}
                            </li>
                        )) : showEmpty ? (
                            <li className="description">
                                {['queued', 'running'].includes(statusCode) ? '等待模型响应…' : '本轮没有额外执行事件。'}
                            </li>
                        ) : null}
                    </ol>
                </div>
            </div>
        </details>
    );
}

function MessageEditor({ initialText, canRevise, sending, onSave, onCancel }) {
    const inputRef = useRef(null);
    const saveRef = useRef(null);
    const [hasText, setHasText] = useState(() => !!initialText.trim());

    useLayoutEffect(() => {
        const input = inputRef.current;
        if (!input) return;
        const stop = event => event.stopPropagation();
        input.addEventListener('change', stop);
        input.focus();
        input.setSelectionRange(input.value.length, input.value.length);
        return () => input.removeEventListener('change', stop);
    }, []);

    const saveDisabled = !canRevise || sending || !hasText;

    function handleSave() {
        if (saveDisabled) return;
        const value = inputRef.current?.value.trim() || '';
        if (!value) {
            syncUpdate(() => setHasText(false));
            return;
        }
        onSave(value);
    }

    return (
        <div
            className="oyiso-agent-message-editor"
            onKeyDown={event => {
                if (event.key === 'Escape') {
                    event.preventDefault();
                    event.stopPropagation();
                    if (!sending) onCancel();
                }
            }}
        >
            <textarea
                ref={inputRef}
                defaultValue={initialText}
                maxLength={4000}
                rows={4}
                aria-label="编辑消息"
                disabled={sending}
                onInput={event => {
                    const next = !!event.currentTarget.value.trim();
                    if (next !== hasText) syncUpdate(() => setHasText(next));
                }}
                onKeyDown={event => {
                    if (event.key === 'Enter' && (event.ctrlKey || event.metaKey) && !event.isComposing) {
                        event.preventDefault();
                        saveRef.current?.click();
                    }
                }}
            />
            <p className="description">将重新回答，并移除后续消息；已执行的站点修改会保留。</p>
            <div className="oyiso-agent-message-editor-actions">
                <button
                    type="button"
                    className="button"
                    data-agent-edit-cancel=""
                    disabled={sending}
                    onClick={onCancel}
                >
                    取消
                </button>
                <button
                    ref={saveRef}
                    type="button"
                    className="button button-primary"
                    data-agent-edit-save=""
                    disabled={saveDisabled}
                    onClick={handleSave}
                >
                    保存并重新发送
                </button>
            </div>
        </div>
    );
}

function MessageActions({ row, isLatestReply, canRevise, onAction }) {
    return (
        <div className="oyiso-agent-message-actions" data-role={row.role} data-latest-reply={isLatestReply ? '' : undefined}>
            {['copy', row.role === 'user' ? 'edit' : 'regenerate'].map(action => {
                const [label, Icon] = actions[action];
                const disabled = action !== 'copy' && !canRevise;
                return (
                    <AgentTooltip key={action} content={label} side="top" disabled={disabled}>
                        <button
                            type="button"
                            className="oyiso-agent-icon-button"
                            aria-label={label}
                            data-agent-message-action={action}
                            disabled={disabled}
                            onClick={event => onAction(row.index, action, event.currentTarget)}
                        >
                            {action === 'copy' ? (
                                <>
                                    <Icon className="oyiso-agent-copy-idle" aria-hidden="true" />
                                    <Check className="oyiso-agent-copy-done" aria-hidden="true" />
                                </>
                            ) : (
                                <Icon aria-hidden="true" />
                            )}
                        </button>
                    </AgentTooltip>
                );
            })}
            <span className="screen-reader-text" role="status" />
        </div>
    );
}

function Message({ row, isLatestReply, canRevise, editor, sending, execution, isLatestExecution, liveStatus, onAction, onSaveEdit, onCancelEdit, paint, getComposer }) {
    const content = useRef(null);
    const { role, text, partial, animate, attachments } = row;
    useLayoutEffect(() => {
        if (content.current && !partial) paint(content.current, text, role, animate);
    }, [text, role, partial, animate, paint]);
    const user = role === 'user';
    const isEditing = !!editor && row.index !== undefined && editor.index === row.index;
    return (
        <article className={`oyiso-agent-message is-${user ? 'user' : 'assistant'}${row.streaming ? ' is-streaming' : ''}${isEditing ? ' is-editing' : ''}`}
            data-agent-message-index={row.index} data-agent-partial={partial ? '' : undefined}
            data-agent-pending={row.pending ? '' : undefined} data-agent-execution-view={row.executionView}>
            <strong className="oyiso-agent-message-role">{user ? '我' : row.label}</strong>
            {row.executionView === undefined ? <div className="oyiso-agent-message-content" ref={content} /> : null}
            {row.fileNames ? <span className="description">{row.fileNames}</span> : null}
            <div data-agent-message-files="">
                {row.index !== undefined ? <MessageAttachments attachments={attachments} composer={getComposer?.()} /> : null}
            </div>
            <div data-agent-message-editor-mount="">
                {row.index !== undefined && isEditing ? (
                    <MessageEditor
                        key={`${editor.id}:${editor.index}:${editor.epoch}`}
                        initialText={editor.text}
                        canRevise={canRevise}
                        sending={sending}
                        onSave={value => onSaveEdit(editor, value)}
                        onCancel={onCancelEdit}
                    />
                ) : null}
            </div>
            {!user ? <div data-agent-proposal-mount="" /> : null}
            {!user ? (
                <div data-agent-execution-mount="">
                    <ExecutionProgress
                        record={execution}
                        isLatest={isLatestExecution}
                        liveStatus={liveStatus}
                    />
                </div>
            ) : null}
            {row.index !== undefined ? (
                <MessageActions row={row} isLatestReply={isLatestReply} canRevise={canRevise && !editor} onAction={onAction} />
            ) : (row.pending || partial ? (
                <div className="oyiso-agent-message-actions is-placeholder" data-role={row.role} aria-hidden="true" />
            ) : null)}
        </article>
    );
}

const defaultExamples = [
    ['检查商品内容', '查找缺少短描述和 SEO 信息的商品，先列出需要完善的内容。'],
    ['完善商品文案', '我想完善一个商品的长短描述和 SEO 信息。请先询问商品 ID，再读取商品并核对现有信息，生成修改预览。'],
];
const pageContextLabels = { post: '文章', page: '页面', product: '商品' };

function getExamples() {
    const seed = window.oyisoAgent?.pageContext;
    if (seed?.post_id && Object.hasOwn(pageContextLabels, seed.post_type)) {
        const type = pageContextLabels[seed.post_type];
        return [
            [`检查当前${type}`, `检查当前${type}的内容，先列出可改进的地方。`],
            [`优化当前${type}`, `优化当前${type}的文案，保留原意${seed.editor === 'frontend' ? '' : '和未保存的修改'}，先生成预览。`],
        ];
    }
    return defaultExamples;
}

function EmptyConversation({ onExample }) {
    const items = getExamples();
    return (
        <div className="oyiso-agent-empty">
            <div className="oyiso-agent-empty-head">
                <span className="oyiso-agent-empty-mark" aria-hidden="true"><SquarePen /></span>
                <div className="oyiso-agent-empty-copy">
                    <h3>一起完成当前的工作</h3>
                    <p>写文章、完善商品，或查询站内数据。告诉我你想做什么。</p>
                </div>
            </div>
            <div className="oyiso-agent-examples">
                {items.map(([label, prompt]) => (
                    <button key={label} type="button" className="button" data-agent-example={prompt} onClick={() => onExample?.(prompt)}>
                        <span>{label}</span>
                        <ArrowUpRight size={13.5} strokeWidth={2} className="oyiso-agent-example-arrow" aria-hidden="true" />
                    </button>
                ))}
            </div>
            <p className="oyiso-agent-empty-note">修改会先生成预览，由你确认后执行。</p>
        </div>
    );
}

function Conversation({ rows, mode, executions, latestExecutionKey, liveStatus, editor, sending, canRevise, onExample, ...callbacks }) {
    if (mode === 'loading') {
        return <div className="oyiso-agent-loading" data-agent-loading role="status"><span className="oyiso-agent-loading-spinner" aria-hidden="true" /><span>正在加载对话…</span></div>;
    }
    if (mode === 'error') return <p className="description">暂时无法加载对话，请点击右上角刷新重试。</p>;
    let lastAssistantKey;
    for (let i = rows.length - 1; i >= 0; i -= 1) {
        if (rows[i].role === 'assistant' && rows[i].index !== undefined && !rows[i].partial) {
            lastAssistantKey = rows[i].key;
            break;
        }
    }
    return (
        <AgentTooltipProvider>
            {mode === 'empty' ? <EmptyConversation onExample={onExample} /> : null}
            {rows.map(row => {
                const execKey = row.executionKey;
                const execution = execKey !== undefined ? executions.get(execKey) : null;
                return (
                    <Message
                        key={row.key}
                        row={row}
                        isLatestReply={row.key === lastAssistantKey}
                        canRevise={canRevise}
                        editor={editor}
                        sending={sending}
                        execution={execution}
                        isLatestExecution={execKey !== undefined && execKey === latestExecutionKey}
                        liveStatus={liveStatus}
                        {...callbacks}
                    />
                );
            })}
        </AgentTooltipProvider>
    );
}

export function mountMessages(container, callbacks) {
    const root = createRoot(container);
    let rows = [];
    let mode = 'empty';
    let canRevise = false;
    let sending = false;
    let editor = null;
    let editorEpoch = 0;
    let executions = new Map();
    let latestExecutionKey;
    let liveStatus = { waiting: false, responseLabel: '正在准备回复…', stateLabel: '尚未开始', statusCode: 'idle' };

    const render = () => syncUpdate(() => root.render(
        <Conversation
            rows={rows}
            mode={mode}
            executions={executions}
            latestExecutionKey={latestExecutionKey}
            liveStatus={liveStatus}
            editor={editor}
            sending={sending}
            canRevise={canRevise}
            {...callbacks}
        />
    ));

    return {
        set(nextRows, nextMode = 'messages', nextExecutions, nextLatestKey) {
            rows = nextRows;
            mode = nextMode;
            if (nextExecutions !== undefined) executions = nextExecutions;
            latestExecutionKey = nextRows.length && (nextMode === 'messages' || nextMode === 'empty') ? nextLatestKey : undefined;
            render();
        },
        submit(message, response, pendingExecution) {
            const kept = rows.filter(row => !row.pending && row.executionView !== 'pending').map(row => (
                row.executionView !== undefined && row.key === message.key
                    ? { ...row, key: 'execution:' + row.executionView }
                    : row
            ));
            rows = kept.concat(message, response);
            mode = 'messages';
            executions = new Map(executions);
            executions.set('pending', pendingExecution);
            latestExecutionKey = 'pending';
            render();
        },
        setExecutions(nextExecutions, nextLatestKey) {
            executions = nextExecutions;
            latestExecutionKey = nextLatestKey;
            if (mode === 'messages' || mode === 'empty') render();
        },
        setLiveStatus(nextStatus) {
            const changed = nextStatus.waiting !== liveStatus.waiting
                || nextStatus.responseLabel !== liveStatus.responseLabel
                || nextStatus.stateLabel !== liveStatus.stateLabel
                || nextStatus.statusCode !== liveStatus.statusCode;
            if (!changed) return;
            liveStatus = nextStatus;
            if ((mode === 'messages' || mode === 'empty') && latestExecutionKey !== undefined) render();
        },
        setRevisionState(allowed, isSending) {
            const nextAllowed = !!allowed;
            const nextSending = !!isSending;
            if (nextAllowed === canRevise && nextSending === sending) return;
            canRevise = nextAllowed;
            sending = nextSending;
            if (mode === 'messages') render();
        },
        openEditor(pending, text) {
            editorEpoch += 1;
            editor = { ...pending, text, epoch: editorEpoch };
            render();
        },
        closeEditor() {
            if (!editor) return null;
            const previous = editor;
            editor = null;
            render();
            return previous;
        },
        isEditing: () => !!editor,
        hasActiveExecution: () => (mode === 'messages' || mode === 'empty') && latestExecutionKey !== undefined && executions.has(latestExecutionKey),
    };
}
