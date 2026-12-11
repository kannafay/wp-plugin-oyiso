import { useCallback, useEffect, useRef, useState } from '@wordpress/element';
import { CircleAlert, CircleCheck, LoaderCircle, RefreshCw, Square } from 'lucide-react';
import { OverlayScrollBox } from '../../../admin/ui/scrollbar';
import { WcModalDialog, joinClasses, requestErrorMessage, responseMessage, sendAjax, useSmoothHeight } from './modal-shell';

export function VariationSplitModal({ session, onClose }) {
    const open = Boolean(session);
    const lastSessionRef = useRef(null);
    if (session) lastSessionRef.current = session;
    const displaySession = session || lastSessionRef.current;
    const productIds = Array.isArray(displaySession?.productIds) ? displaySession.productIds : [];
    const total = productIds.length;

    const [phase, setPhase] = useState('ready'); // 'empty' | 'ready' | 'running' | 'stopped' | 'done'
    const [processed, setProcessed] = useState(0);
    const [logs, setLogs] = useState([]);

    const sessionRef = useRef(session);
    sessionRef.current = session;
    const stopFlagRef = useRef(false);
    const activeReqRef = useRef(null);
    const logViewportRef = useRef(null);
    const logSeqRef = useRef(0);

    const appendLog = useCallback((text, tone = 'info') => {
        logSeqRef.current += 1;
        setLogs(prev => [...prev, { id: logSeqRef.current, text, tone }]);
    }, []);

    // Auto-scroll log viewport to bottom as new lines arrive
    useEffect(() => {
        const vp = logViewportRef.current;
        if (!vp) return;
        vp.scrollTop = vp.scrollHeight;
    }, [logs.length]);

    // Abort pending work on close without flashing UI during exit fade; reset cleanly on next open
    useEffect(() => {
        stopFlagRef.current = true;
        if (activeReqRef.current) {
            activeReqRef.current.abort();
            activeReqRef.current = null;
        }
        if (!session) {
            return undefined;
        }
        setProcessed(0);
        setLogs([]);
        const ids = Array.isArray(session.productIds) ? session.productIds : [];
        setPhase(ids.length > 0 ? 'ready' : 'empty');
        return undefined;
    }, [session?.id]);

    useEffect(() => () => {
        stopFlagRef.current = true;
        if (activeReqRef.current) {
            activeReqRef.current.abort();
            activeReqRef.current = null;
        }
    }, []);

    const handleClose = useCallback(() => {
        if (phase === 'running') return;
        onClose?.();
    }, [phase, onClose]);

    const handleStart = async () => {
        const curSession = sessionRef.current;
        if (!curSession || phase !== 'ready' || !total) return;

        stopFlagRef.current = false;
        setPhase('running');
        setProcessed(0);
        setLogs([]);
        appendLog(`开始拆分 ${total} 个产品…`);

        let completedCount = 0;

        for (let i = 0; i < total; i += 1) {
            if (stopFlagRef.current || sessionRef.current?.id !== curSession.id) {
                break;
            }
            const productId = productIds[i];
            appendLog(`正在处理产品 #${productId} (${i + 1}/${total})…`);

            const req = sendAjax({
                url: curSession.config.ajaxurl,
                timeout: 120000,
                data: {
                    action: curSession.config.action,
                    nonce: curSession.config.nonce,
                    product_id: productId,
                },
            });
            activeReqRef.current = req;
            const res = await req.promise;
            activeReqRef.current = null;

            if (sessionRef.current?.id !== curSession.id) {
                return;
            }

            if (res.ok && res.resp && res.resp.success) {
                const data = res.resp.data || {};
                appendLog(`✓ ${data.message || `产品 #${productId} 处理完成`}`, 'success');
                if (Array.isArray(data.errors) && data.errors.length > 0) {
                    data.errors.forEach(err => appendLog(`  ⚠ ${err}`, 'error'));
                }
            } else if (!res.aborted) {
                const errMsg = res.ok
                    ? responseMessage(res.resp, '未知错误')
                    : requestErrorMessage(res.xhr, res.status, '请求失败');
                appendLog(`✗ #${productId}: ${errMsg}`, 'error');
            }

            completedCount += 1;
            setProcessed(completedCount);

            if (stopFlagRef.current) {
                appendLog(`⚠ 已手动停止，已处理 ${completedCount} 个产品。`, 'error');
                setPhase('stopped');
                return;
            }
        }

        if (sessionRef.current?.id !== curSession.id) return;

        if (stopFlagRef.current) {
            appendLog(`⚠ 已手动停止，已处理 ${completedCount} 个产品。`, 'error');
            setPhase('stopped');
        } else {
            appendLog('✓ 全部完成！', 'success');
            setPhase('done');
        }
    };

    const handleStop = () => {
        if (phase !== 'running') return;
        stopFlagRef.current = true;
    };

    const pct = total > 0 ? Math.round((processed / total) * 100) : 0;
    const isRunning = phase === 'running';
    const isFinished = phase === 'done' || phase === 'stopped';

    const splitStackHeightRef = useSmoothHeight(
        `${phase}|${logs.length > 0 ? 1 : 0}`,
        { resetKey: displaySession?.id || 0 }
    );

    return (
        <WcModalDialog
            open={open}
            onRequestClose={handleClose}
            title="拆分变体为单品"
            size={phase === 'empty' ? 'sm' : 'md'}
            busy={isRunning}
            id="oyiso-split-modal"
            footer={phase === 'empty' ? (
                <button
                    type="button"
                    className="oyiso-wc-btn oyiso-wc-btn--primary"
                    onClick={handleClose}
                >
                    知道了
                </button>
            ) : (
                <>
                    {isRunning ? (
                        <button
                            type="button"
                            className="oyiso-wc-btn oyiso-wc-btn--danger-ghost"
                            onClick={handleStop}
                        >
                            <Square size={12.5} strokeWidth={2.2} aria-hidden="true" />
                            停止
                        </button>
                    ) : (
                        <>
                            <button
                                type="button"
                                className="oyiso-wc-btn"
                                onClick={handleClose}
                            >
                                {isFinished ? '关闭' : '取消'}
                            </button>
                            {isFinished ? (
                                <button
                                    type="button"
                                    className="oyiso-wc-btn oyiso-wc-btn--primary"
                                    onClick={() => window.location.reload()}
                                >
                                    <RefreshCw size={13.5} strokeWidth={2} aria-hidden="true" />
                                    刷新页面
                                </button>
                            ) : (
                                <button
                                    type="button"
                                    className="oyiso-wc-btn oyiso-wc-btn--primary"
                                    onClick={handleStart}
                                >
                                    开始拆分
                                </button>
                            )}
                        </>
                    )}
                </>
            )}
        >
            {phase === 'empty' ? (
                <p className="oyiso-wc-modal-desc">请先勾选需要拆分的可变产品。</p>
            ) : (
                <div ref={splitStackHeightRef} className="oyiso-wc-split-stack">
                    <p className="oyiso-wc-modal-desc">
                        即将拆分 {total} 个产品（仅可变产品会被处理）。
                    </p>

                    <div className="oyiso-wc-split-progress-card">
                        <div className="oyiso-wc-split-progress-meta">
                            <span className="oyiso-wc-split-progress-status">
                                {phase === 'running' ? (
                                    <>
                                        <LoaderCircle size={14} strokeWidth={2} className="oyiso-wc-spinner" aria-hidden="true" />
                                        <span>正在拆分…</span>
                                    </>
                                ) : phase === 'done' ? (
                                    <>
                                        <CircleCheck size={14} strokeWidth={2} color="#16a34a" aria-hidden="true" />
                                        <span>全部完成</span>
                                    </>
                                ) : phase === 'stopped' ? (
                                    <>
                                        <CircleAlert size={14} strokeWidth={2} color="#d97706" aria-hidden="true" />
                                        <span>已手动停止</span>
                                    </>
                                ) : (
                                    <span>准备就绪</span>
                                )}
                            </span>
                            <span className="oyiso-wc-split-progress-count">
                                {processed} / {total} ({pct}%)
                            </span>
                        </div>
                        <div className="oyiso-wc-split-track" role="progressbar" aria-valuenow={pct} aria-valuemin={0} aria-valuemax={100}>
                            <div
                                className={joinClasses(
                                    'oyiso-wc-split-bar',
                                    phase === 'done' && 'is-done',
                                    phase === 'stopped' && 'is-stopped'
                                )}
                                style={{ width: `${pct}%` }}
                            />
                        </div>
                    </div>

                    {logs.length > 0 ? (
                        <OverlayScrollBox
                            className="oyiso-wc-split-log-box"
                            viewportClassName="oyiso-wc-split-log-viewport"
                            viewportRef={logViewportRef}
                        >
                            <div className="oyiso-wc-split-log-list" role="log" aria-live="polite">
                                {logs.map(entry => (
                                    <div
                                        key={entry.id}
                                        className={joinClasses(
                                            'oyiso-wc-split-log-entry',
                                            entry.tone === 'success' && 'is-success',
                                            entry.tone === 'error' && 'is-error'
                                        )}
                                    >
                                        {entry.text}
                                    </div>
                                ))}
                            </div>
                        </OverlayScrollBox>
                    ) : null}
                </div>
            )}
        </WcModalDialog>
    );
}
