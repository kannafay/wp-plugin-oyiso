import { memo } from '@wordpress/element';
import { ArrowUp, ChevronLeft, ChevronRight, FileText, Paperclip, RefreshCw, Square, SquareCheck, X } from 'lucide-react';

export function IconButton({ icon: Icon, label, ...props }) {
    return (
        <button type="button" className="oyiso-agent-icon-button" aria-label={label} title={label} {...props}>
            <Icon aria-hidden="true" />
        </button>
    );
}

const ResizeHandles = memo(function ResizeHandles() {
    return ['w', 'e', 'n', 's', 'nw', 'ne', 'sw', 'se'].map(edge => {
        const side = edge.length === 1;
        const vertical = edge === 'w' || edge === 'e';
        return (
            <div key={edge} className="oyiso-agent-resize" data-agent-resize={edge}
                role={side ? 'separator' : undefined} tabIndex={side ? 0 : undefined}
                aria-label={side ? (vertical ? '调整助手宽度' : '调整助手高度') : undefined}
                aria-orientation={side ? (vertical ? 'vertical' : 'horizontal') : undefined}
                aria-controls={side ? 'oyiso-agent-panel' : undefined} aria-hidden={side ? undefined : true} />
        );
    });
});

const HistoryPane = memo(function HistoryPane() {
    return (
        <>
            <section id="oyiso-agent-panel-history" className="oyiso-agent-panel-history" data-agent-runs="panel"
                aria-labelledby="oyiso-agent-history-title" hidden>
                <div className="oyiso-agent-history-inner">
                    <div className="oyiso-agent-history-heading">
                        <h3 id="oyiso-agent-history-title">对话记录</h3>
                        <IconButton icon={SquareCheck} label="选择对话" data-agent-history-manage aria-pressed={false} />
                        <IconButton icon={RefreshCw} label="刷新记录" data-agent-history-refresh />
                        <IconButton icon={X} label="关闭对话记录" data-agent-history-back />
                    </div>
                    <div className="oyiso-agent-history-selection" data-agent-history-selection hidden>
                        <label><input type="checkbox" data-agent-history-all /> 本页</label>
                        <span data-agent-history-count>已选 0</span>
                        <button type="button" className="button button-small" data-agent-history-delete disabled>删除</button>
                    </div>
                    <p className="oyiso-agent-history-notice" data-agent-history-notice role="status" aria-live="polite" />
                    <ul className="oyiso-agent-history-list" data-agent-history-body aria-label="历史对话" />
                    <div className="oyiso-agent-pagination">
                        <IconButton icon={ChevronLeft} label="上一页" data-agent-history-prev />
                        <span data-agent-history-page />
                        <IconButton icon={ChevronRight} label="下一页" data-agent-history-next />
                    </div>
                </div>
            </section>
            <button type="button" className="oyiso-agent-history-dismiss" data-agent-history-dismiss tabIndex={-1}
                aria-label="关闭对话记录" hidden />
        </>
    );
});

const ConversationBody = memo(function ConversationBody() {
    return (
        <>
            <div className="oyiso-agent-page-context-line">
                <FileText aria-hidden="true" />
                <p className="oyiso-agent-page-context" data-agent-page-context hidden />
            </div>
            <p className="oyiso-agent-notice" data-agent-notice role="status" aria-live="polite" />
            <div className="oyiso-agent-scroll">
                <details className="oyiso-agent-legacy-proposals" data-agent-legacy-proposals hidden>
                    <summary>早期操作方案</summary>
                    <div data-agent-changes className="oyiso-agent-changes" />
                </details>
                <div className="oyiso-agent-messages" data-agent-messages role="log" aria-label="对话内容" aria-live="polite" />
            </div>
            <div data-agent-progress-parking hidden>
                <details className="oyiso-agent-progress" hidden>
                    <summary>
                        <span className="oyiso-agent-progress-title">执行过程</span>
                        <span className="oyiso-agent-progress-state" data-agent-status>尚未开始</span>
                    </summary>
                    <div className="oyiso-agent-progress-body">
                        <p className="description oyiso-agent-progress-usage" data-agent-usage />
                        <ol className="oyiso-agent-progress-events" data-agent-events />
                    </div>
                </details>
                <span className="oyiso-agent-response-status" data-agent-response-status role="status" aria-live="polite" hidden>
                    <span className="oyiso-agent-response-dot" aria-hidden="true" /><span data-agent-response-label>正在准备回复…</span>
                </span>
            </div>
        </>
    );
});

const ContextMeter = memo(function ContextMeter() {
    return (
        <span className="oyiso-agent-context" data-agent-context>
            <button type="button" className="oyiso-agent-context-button" data-agent-context-button
                aria-label="上下文用量尚未获取" aria-describedby="oyiso-agent-context-detail">
                <svg viewBox="0 0 24 24" aria-hidden="true">
                    <circle className="oyiso-agent-context-track" cx="12" cy="12" r="9" />
                    <circle className="oyiso-agent-context-value" cx="12" cy="12" r="9" pathLength="100" strokeDasharray="100" strokeDashoffset="100" />
                </svg>
                <span data-agent-context-percent>—</span>
            </button>
            <span className="oyiso-agent-context-detail" id="oyiso-agent-context-detail" role="tooltip">
                <strong>上下文用量</strong>
                <span data-agent-context-count>最近输入：—</span>
                <span data-agent-context-limit>模型容量：未知</span>
            </span>
        </span>
    );
});

function Composer({ modelPicker }) {
    return (
        <div className="oyiso-agent-composer">
            <div className="oyiso-agent-composer-surface">
                <label className="screen-reader-text" htmlFor="oyiso-agent-prompt">任务指令</label>
                <div className="oyiso-agent-attachments" data-agent-attachments hidden />
                <textarea id="oyiso-agent-prompt" rows={1} maxLength={4000} placeholder="发送消息，或粘贴图片和文件…" />
                <div className="oyiso-agent-composer-actions">
                    <IconButton icon={Paperclip} label="添加附件" data-agent-attach />
                    <input type="file" data-agent-file multiple
                        accept="image/png,image/jpeg,image/webp,image/gif,video/mp4,video/webm,.mp4,.webm,application/pdf,.txt,.md,.csv,.tsv,.json,.html,.htm,.xml,.log,.yaml,.yml,.css,.js,.ts,.php,.sql" hidden />
                    {modelPicker}
                    <div className="oyiso-agent-composer-submit">
                        <ContextMeter />
                        <button type="button" className="button oyiso-agent-composer-control" data-agent-cancel aria-label="停止回复" title="停止回复" hidden>
                            <Square aria-hidden="true" />
                        </button>
                        <button type="button" className="button button-primary oyiso-agent-composer-control" data-agent-send aria-label="发送" title="发送">
                            <ArrowUp aria-hidden="true" />
                        </button>
                    </div>
                </div>
            </div>
        </div>
    );
}

export function PanelLayout({ historyToggle, toolbar, modelPicker }) {
    return (
        <>
            <ResizeHandles />
            <header className="oyiso-agent-panel-heading" data-agent-drag tabIndex={-1}>
                <div className="oyiso-agent-panel-start">
                    {historyToggle}
                    <h2 id="oyiso-agent-title">AI 助手</h2>
                </div>
                <div className="oyiso-agent-panel-actions">{toolbar}</div>
            </header>
            <div className="oyiso-agent-panel-body">
                <HistoryPane />
                <div id="oyiso-agent-chat" className="oyiso-agent">
                    <ConversationBody />
                    <Composer modelPicker={modelPicker} />
                </div>
            </div>
        </>
    );
}
