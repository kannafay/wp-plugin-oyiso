import { createRoot, flushSync, useLayoutEffect, useRef } from '@wordpress/element';
import { Copy, Pencil, RotateCw, SquarePen } from 'lucide-react';

const actions = {
    copy: ['复制消息', Copy],
    edit: ['编辑消息', Pencil],
    regenerate: ['重新回答', RotateCw],
};

function MessageActions({ row, canRevise, onAction }) {
    return (
        <div className="oyiso-agent-message-actions" data-role={row.role}>
            {['copy', row.role === 'user' ? 'edit' : 'regenerate'].map(action => {
                const [label, Icon] = actions[action];
                return (
                    <button key={action} type="button" className="oyiso-agent-icon-button" title={label} aria-label={label}
                        data-agent-message-action={action} disabled={action !== 'copy' && !canRevise}
                        onClick={event => onAction(row.index, action, event.currentTarget)}>
                        <Icon aria-hidden="true" />
                    </button>
                );
            })}
            <span className="screen-reader-text" role="status" />
        </div>
    );
}

function Message({ row, canRevise, onAction, paint, renderFiles }) {
    const content = useRef(null);
    const files = useRef(null);
    const { role, text, partial, animate, attachments, attachmentsKey } = row;
    useLayoutEffect(() => {
        if (content.current && !partial) paint(content.current, text, role, animate);
    }, [text, role, partial, animate, paint]);
    useLayoutEffect(() => {
        const host = files.current;
        if (!host) return;
        renderFiles(host, attachments);
        return () => host.replaceChildren();
    // Saved attachments are immutable until their serialized values change.
    }, [attachmentsKey, renderFiles]);
    const user = role === 'user';
    return (
        <article className={`oyiso-agent-message is-${user ? 'user' : 'assistant'}${row.streaming ? ' is-streaming' : ''}`}
            data-agent-message-index={row.index} data-agent-partial={partial ? '' : undefined}
            data-agent-pending={row.pending ? '' : undefined} data-agent-execution-view={row.executionView}>
            <strong className="oyiso-agent-message-role">{user ? '我' : row.label}</strong>
            {!user ? <div data-agent-execution-mount /> : null}
            {row.executionView === undefined ? <div className="oyiso-agent-message-content" ref={content} /> : null}
            {row.fileNames ? <span className="description">{row.fileNames}</span> : null}
            {row.index !== undefined ? (
                <>
                    <div data-agent-message-files ref={files} />
                    <MessageActions row={row} canRevise={canRevise} onAction={onAction} />
                    <div data-agent-message-editor-mount />
                    {!user ? <div data-agent-proposal-mount /> : null}
                </>
            ) : null}
        </article>
    );
}

const examples = [
    ['检查商品内容', '查找缺少短描述和 SEO 信息的商品，先列出需要完善的内容。'],
    ['完善商品文案', '我想完善一个商品的长短描述和 SEO 信息。请先询问商品 ID，再读取商品并核对现有信息，生成修改预览。'],
];

function EmptyConversation() {
    return (
        <div className="oyiso-agent-empty">
            <span className="oyiso-agent-empty-mark" aria-hidden="true"><SquarePen /></span>
            <h3>一起完成当前的工作</h3>
            <p>写文章、完善商品，或查询站内数据。告诉我你想做什么。</p>
            <div className="oyiso-agent-examples">
                {examples.map(([label, prompt]) => <button key={label} type="button" className="button" data-agent-example={prompt}>{label}</button>)}
            </div>
            <p className="oyiso-agent-empty-note">修改会先生成预览，由你确认后执行。</p>
        </div>
    );
}

function Conversation({ rows, mode, ...callbacks }) {
    if (mode === 'loading') {
        return <div className="oyiso-agent-loading" data-agent-loading role="status"><span className="oyiso-agent-loading-spinner" aria-hidden="true" /><span>正在加载对话…</span></div>;
    }
    if (mode === 'error') return <p className="description">暂时无法加载对话，请点击右上角刷新重试。</p>;
    return (
        <>
            {mode === 'empty' ? <EmptyConversation /> : null}
            {rows.map(row => <Message key={row.key} row={row} {...callbacks} />)}
        </>
    );
}

export function mountMessages(container, callbacks) {
    const root = createRoot(container);
    let rows = [];
    let mode = 'empty';
    let canRevise = false;
    const render = () => flushSync(() => root.render(<Conversation rows={rows} mode={mode} canRevise={canRevise} {...callbacks} />));
    return {
        set(nextRows, nextMode = 'messages') {
            rows = nextRows;
            mode = nextMode;
            render();
        },
        submit(message, response) {
            rows = rows.filter(row => !row.pending && row.executionView !== 'pending').concat(message, response);
            mode = 'messages';
            render();
        },
        allowRevision(allowed) {
            if (allowed === canRevise) return;
            canRevise = allowed;
            if (mode === 'messages') render();
        },
    };
}
