import { flushSync, memo, useEffect, useLayoutEffect, useRef, useState } from '@wordpress/element';
import { Checkbox } from '@base-ui/react/checkbox';
import { Tooltip } from '@base-ui/react/tooltip';
import { ArrowUp, Check, CircleAlert, FileText, Info, Minus, Paperclip, X } from 'lucide-react';
import { OverlayScrollBox } from '../../admin/ui/scrollbar';

const DETAILS_EASING = 'cubic-bezier(0.32, 0.72, 0, 1)';

function syncUpdate(fn) {
    try {
        flushSync(fn);
    } catch {
        fn();
    }
}

export function AgentCheckbox({ indeterminate = false, ...props }) {
    const Icon = indeterminate ? Minus : Check;
    return (
        <Checkbox.Root {...props} className="oyiso-agent-checkbox" indeterminate={indeterminate}>
            <Checkbox.Indicator className="oyiso-agent-checkbox-indicator">
                <Icon aria-hidden="true" />
            </Checkbox.Indicator>
        </Checkbox.Root>
    );
}

export function AgentTooltipProvider({ delay = 260, closeDelay = 0, timeout = 360, children }) {
    return (
        <Tooltip.Provider delay={delay} closeDelay={closeDelay} timeout={timeout}>
            {children}
        </Tooltip.Provider>
    );
}

function isTooltipTargetTruncated(root) {
    if (!root) return false;
    const isOverflowing = el => {
        if (!el || typeof el.scrollWidth !== 'number' || typeof el.clientWidth !== 'number') return false;
        return (el.clientWidth > 0 && el.scrollWidth > el.clientWidth + 1)
            || (el.clientHeight > 0 && el.scrollHeight > el.clientHeight + 1);
    };
    if (isOverflowing(root)) return true;
    if (typeof root.querySelectorAll === 'function') {
        for (const child of root.querySelectorAll('[data-tooltip-ellipsis]')) {
            if (isOverflowing(child)) return true;
        }
    }
    return false;
}

export function AgentTooltip({
    content,
    side = 'top',
    align = 'center',
    sideOffset = 6,
    disabled = false,
    allowDisabled = false,
    onlyWhenTruncated = false,
    children,
}) {
    const triggerRef = useRef(null);
    const [open, setOpen] = useState(false);
    const hasContent = content !== null && content !== undefined && content !== '';
    const isDisabled = Boolean(!hasContent || disabled || (!allowDisabled && children?.props?.disabled));
    useEffect(() => {
        if (isDisabled) setOpen(false);
    }, [isDisabled]);
    return (
        <Tooltip.Root
            open={isDisabled ? false : open}
            onOpenChange={(nextOpen, details) => {
                if (nextOpen && details?.reason === 'trigger-focus') {
                    const target = details?.event?.target;
                    try {
                        if (!target?.matches?.(':focus-visible')) return;
                    } catch {
                        return;
                    }
                }
                if (nextOpen && onlyWhenTruncated && !isTooltipTargetTruncated(triggerRef.current)) {
                    return;
                }
                setOpen(nextOpen);
            }}
            disabled={isDisabled}
            disableHoverablePopup
        >
            <Tooltip.Trigger ref={triggerRef} render={children} />
            {hasContent ? (
                <Tooltip.Portal>
                    <Tooltip.Positioner
                        className="oyiso-agent-tooltip-positioner"
                        side={side}
                        align={align}
                        sideOffset={sideOffset}
                        collisionPadding={8}
                        positionMethod="fixed"
                    >
                        <Tooltip.Popup className="oyiso-agent-tooltip">
                            <span className="oyiso-agent-tooltip-content">{content}</span>
                        </Tooltip.Popup>
                    </Tooltip.Positioner>
                </Tooltip.Portal>
            ) : null}
        </Tooltip.Root>
    );
}

export function SmoothDetails({ open, className, summary, children, clipClassName = 'oyiso-agent-details-clip', onToggle, ...props }) {
    const detailsRef = useRef(null);
    const clipRef = useRef(null);
    const animRef = useRef(null);
    const prevOpenRef = useRef(open);

    useEffect(() => () => {
        if (animRef.current) {
            animRef.current.cancel();
            animRef.current = null;
        }
    }, []);

    const animateState = nextOpen => {
        const details = detailsRef.current;
        const clip = clipRef.current;
        if (!details) return;
        if (!clip || typeof clip.animate !== 'function' || window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) {
            delete details.dataset.closing;
            details.open = nextOpen;
            return;
        }
        const liveHeight = animRef.current ? clip.getBoundingClientRect().height : null;
        if (animRef.current) {
            animRef.current.cancel();
            animRef.current = null;
        }
        if (nextOpen) {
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
                { duration: 240, easing: DETAILS_EASING }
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
                { duration: 190, easing: DETAILS_EASING }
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

    useLayoutEffect(() => {
        if (open === undefined || prevOpenRef.current === open) return;
        prevOpenRef.current = open;
        const details = detailsRef.current;
        if (!details) return;
        const currentlyOpen = details.open && !details.hasAttribute('data-closing');
        if (currentlyOpen !== Boolean(open)) {
            animateState(Boolean(open));
        }
    }, [open]);

    const handleSummaryMouseDown = event => {
        if (event.detail > 1) event.preventDefault();
    };

    const handleSummaryClick = event => {
        const details = detailsRef.current;
        const clip = clipRef.current;
        if (!details || !clip || typeof clip.animate !== 'function') return;
        if (window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) return;
        event.preventDefault();
        const wasClosing = details.hasAttribute('data-closing');
        const currentlyOpen = details.open && !wasClosing;
        animateState(!currentlyOpen);
    };

    return (
        <details
            ref={detailsRef}
            className={className}
            open={open === undefined ? undefined : Boolean(prevOpenRef.current)}
            onToggle={onToggle}
            {...props}
        >
            <summary onMouseDown={handleSummaryMouseDown} onClick={handleSummaryClick}>
                {summary}
            </summary>
            <div ref={clipRef} className={clipClassName}>
                {children}
            </div>
        </details>
    );
}

export function IconButton({ icon: Icon, label, tooltipSide = 'bottom', ...props }) {
    return (
        <AgentTooltip content={label} side={tooltipSide} disabled={props.disabled}>
            <button type="button" className="oyiso-agent-icon-button" aria-label={label} {...props}>
                <Icon aria-hidden="true" />
            </button>
        </AgentTooltip>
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
                aria-labelledby="oyiso-agent-history-title" hidden />
            <button type="button" className="oyiso-agent-history-dismiss" data-agent-history-dismiss tabIndex={-1}
                aria-label="关闭对话记录" hidden />
        </>
    );
});

const ConversationScroll = memo(function ConversationScroll({ legacyProposalsHidden }) {
    return (
        <OverlayScrollBox
            className="oyiso-agent-scroll-box"
            viewportClassName="oyiso-agent-scroll"
            options={{ scrollbars: { autoHide: 'leave', autoHideDelay: 600 } }}
        >
            <SmoothDetails
                className="oyiso-agent-legacy-proposals"
                data-agent-legacy-proposals=""
                hidden={legacyProposalsHidden}
                summary="早期操作方案"
            >
                <div data-agent-changes className="oyiso-agent-changes" />
            </SmoothDetails>
            <div className="oyiso-agent-messages" data-agent-messages role="log" aria-label="对话内容" aria-live="polite" />
        </OverlayScrollBox>
    );
});

function NoticeBar({ notice, sendDisabled, onDismiss }) {
    const active = Boolean(notice?.text);
    const lastRef = useRef({ text: '', error: false, hasRetry: false });
    if (active) {
        lastRef.current = {
            text: notice.text,
            error: !!notice.error,
            hasRetry: Boolean(notice.retry),
        };
    }
    const text = active ? notice.text : lastRef.current.text;
    const isError = active ? !!notice.error : lastRef.current.error;
    const retry = active ? (notice?.retry || null) : null;
    const showRetryShell = active ? Boolean(retry) : lastRef.current.hasRetry;
    const persistent = !!notice?.persistent;
    const shouldAutoDismiss = active && !isError && !retry && !persistent && typeof onDismiss === 'function';
    const [paused, setPaused] = useState(false);

    useEffect(() => {
        if (!shouldAutoDismiss || paused) return undefined;
        const timer = window.setTimeout(() => {
            onDismiss();
        }, 4500);
        return () => window.clearTimeout(timer);
    }, [shouldAutoDismiss, paused, notice?.id, notice?.text, onDismiss]);

    useEffect(() => {
        if (!active && paused) setPaused(false);
    }, [active, paused]);

    const Icon = isError ? CircleAlert : Info;
    return (
        <div
            className={`oyiso-agent-notice${isError ? ' is-error' : ''}`}
            data-agent-notice
            role="status"
            aria-live="polite"
            aria-hidden={!active || undefined}
            hidden={!active}
            onMouseEnter={() => { if (shouldAutoDismiss) setPaused(true); }}
            onMouseLeave={() => { if (paused) setPaused(false); }}
            onFocus={() => { if (shouldAutoDismiss) setPaused(true); }}
            onBlur={event => {
                if (paused && !event.currentTarget.contains(event.relatedTarget)) setPaused(false);
            }}
        >
            <Icon size={15} strokeWidth={2.2} className="oyiso-agent-notice-icon" aria-hidden="true" />
            <span className="oyiso-agent-notice-text">{text}</span>
            {text && showRetryShell ? (
                active && retry ? (
                    <button
                        type="button"
                        className="oyiso-agent-notice-action"
                        data-agent-retry
                        disabled={sendDisabled}
                        onClick={retry}
                    >
                        重试此消息
                    </button>
                ) : (
                    <span className="oyiso-agent-notice-action" aria-hidden="true">
                        重试此消息
                    </span>
                )
            ) : null}
            {text && onDismiss ? (
                <button
                    type="button"
                    className="oyiso-agent-notice-close"
                    aria-label="关闭提示"
                    disabled={!active}
                    tabIndex={active ? undefined : -1}
                    onClick={onDismiss}
                >
                    <X size={14} strokeWidth={2} aria-hidden="true" />
                </button>
            ) : null}
        </div>
    );
}

function ParkedProgress({ parked, statusLabel, statusCode, waiting, responseLabel }) {
    return (
        <div data-agent-progress-parking hidden>
            {parked ? (
                <details className="oyiso-agent-progress" data-status={statusCode || 'idle'} data-waiting={waiting ? '' : undefined} hidden>
                    <summary>
                        <span className="oyiso-agent-progress-title" hidden={waiting}>执行过程</span>
                        <span className="oyiso-agent-progress-state" data-agent-status hidden={waiting}>
                            {statusLabel || '尚未开始'}
                        </span>
                        <span className="oyiso-agent-response-status" data-agent-response-status role="status" aria-live="polite" hidden={!waiting}>
                            <span className="oyiso-agent-response-dot" aria-hidden="true" />
                            <span data-agent-response-label>{responseLabel || '正在准备回复…'}</span>
                        </span>
                    </summary>
                    <div className="oyiso-agent-progress-clip">
                        <div className="oyiso-agent-progress-body">
                            <p className="description oyiso-agent-progress-usage" data-agent-usage />
                            <ol className="oyiso-agent-progress-events" data-agent-events />
                        </div>
                    </div>
                </details>
            ) : null}
        </div>
    );
}

function ContextMeter({ context }) {
    const [dismissed, setDismissed] = useState(false);
    return (
        <span
            className="oyiso-agent-context"
            data-agent-context
            data-level={context.level}
            data-dismissed={dismissed ? 'true' : undefined}
            onMouseEnter={() => { if (dismissed) syncUpdate(() => setDismissed(false)); }}
            onFocus={() => { if (dismissed) syncUpdate(() => setDismissed(false)); }}
            onKeyDown={event => {
                if (event.key !== 'Escape' || dismissed) return;
                event.preventDefault();
                event.stopPropagation();
                syncUpdate(() => setDismissed(true));
            }}
        >
            <button
                type="button"
                className="oyiso-agent-context-button"
                data-agent-context-button
                aria-busy={String(!!context.compacting)}
                aria-label={context.label}
                aria-describedby="oyiso-agent-context-detail"
            >
                <svg viewBox="0 0 24 24" aria-hidden="true">
                    <circle className="oyiso-agent-context-track" cx="12" cy="12" r="9" />
                    <circle
                        className="oyiso-agent-context-value"
                        cx="12"
                        cy="12"
                        r="9"
                        pathLength="100"
                        strokeDasharray="100"
                        strokeDashoffset={String(context.offset)}
                    />
                </svg>
                <span data-agent-context-percent>{context.percent}</span>
            </button>
            <span className="oyiso-agent-context-detail" id="oyiso-agent-context-detail" role="tooltip">
                <strong>上下文用量</strong>
                <span data-agent-context-count>{context.count}</span>
                <span data-agent-context-limit>{context.limit}</span>
            </span>
        </span>
    );
}

function Composer({ view, actions, modelPicker }) {
    const sendLabel = view.sending ? '正在发送' : '发送';
    const stopLabel = view.stopping ? '正在停止' : '停止回复';
    return (
        <div className="oyiso-agent-composer">
            <div className="oyiso-agent-composer-surface">
                <label className="screen-reader-text" htmlFor="oyiso-agent-prompt">任务指令</label>
                <div className="oyiso-agent-attachments" data-agent-attachments hidden />
                <textarea
                    id="oyiso-agent-prompt"
                    rows={1}
                    maxLength={4000}
                    placeholder="发送消息，或粘贴图片和文件…"
                    disabled={view.promptDisabled}
                />
                <div className="oyiso-agent-composer-actions">
                    <IconButton icon={Paperclip} label="添加附件" tooltipSide="top" data-agent-attach disabled={view.promptDisabled} />
                    <input
                        type="file"
                        data-agent-file
                        multiple
                        disabled={view.promptDisabled}
                        accept="image/png,image/jpeg,image/webp,image/gif,video/mp4,video/webm,.mp4,.webm,application/pdf,.txt,.md,.csv,.tsv,.json,.html,.htm,.xml,.log,.yaml,.yml,.css,.js,.ts,.php,.sql"
                        hidden
                    />
                    {modelPicker}
                    <div className="oyiso-agent-composer-submit">
                        <ContextMeter context={view.context} />
                        <AgentTooltip content={stopLabel} side="top" disabled={!view.active || view.stopping}>
                            <button
                                type="button"
                                className={`button oyiso-agent-composer-control${view.stopping ? ' is-sending' : ''}`}
                                data-agent-cancel
                                aria-label={stopLabel}
                                aria-busy={String(!!view.stopping)}
                                hidden={!view.active}
                                disabled={view.stopping}
                                onClick={actions.cancel}
                            >
                                <svg viewBox="0 0 24 24" aria-hidden="true">
                                    <rect x="6.5" y="6.5" width="11" height="11" rx="2.5" />
                                </svg>
                            </button>
                        </AgentTooltip>
                        <AgentTooltip content={sendLabel} side="top" disabled={view.active || view.sendDisabled}>
                            <button
                                type="button"
                                className={`button button-primary oyiso-agent-composer-control${view.sending ? ' is-sending' : ''}`}
                                data-agent-send
                                aria-label={sendLabel}
                                aria-busy={String(!!view.sending)}
                                hidden={view.active}
                                disabled={view.sendDisabled}
                                onClick={actions.send}
                            >
                                <ArrowUp aria-hidden="true" />
                            </button>
                        </AgentTooltip>
                    </div>
                </div>
            </div>
        </div>
    );
}

export function PanelLayout({ view, actions, historyToggle, toolbar, modelPicker, onDismissNotice }) {
    return (
        <>
            <ResizeHandles />
            <div className="oyiso-agent-sheet-handle" data-agent-sheet-handle aria-hidden="true">
                <span className="oyiso-agent-sheet-grabber" />
            </div>
            <header className="oyiso-agent-panel-heading" data-agent-drag tabIndex={-1}>
                <div className="oyiso-agent-panel-start">
                    <h2 id="oyiso-agent-title">AI 助手</h2>
                    {historyToggle}
                </div>
                <div className="oyiso-agent-panel-actions">{toolbar}</div>
            </header>
            <div className="oyiso-agent-panel-body">
                <HistoryPane />
                <div id="oyiso-agent-chat" className="oyiso-agent">
                    <div className="oyiso-agent-page-context-line">
                        <FileText aria-hidden="true" />
                        <AgentTooltip content={view.pageContextTooltip} side="bottom" disabled={!view.pageContextTooltip}>
                            <p className="oyiso-agent-page-context" data-agent-page-context hidden />
                        </AgentTooltip>
                    </div>
                    <NoticeBar notice={view.notice} sendDisabled={view.sendDisabled} onDismiss={onDismissNotice} />
                    <ConversationScroll legacyProposalsHidden={view.legacyProposalsHidden} />
                    <ParkedProgress
                        parked={view.progressParked}
                        statusLabel={view.progressStatusLabel}
                        statusCode={view.progressStatusCode}
                        waiting={view.progressWaiting}
                        responseLabel={view.progressResponseLabel}
                    />
                    <Composer view={view} actions={actions} modelPicker={modelPicker} />
                </div>
            </div>
        </>
    );
}
