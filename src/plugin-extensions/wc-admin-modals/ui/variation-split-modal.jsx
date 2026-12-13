import { useCallback, useEffect, useMemo, useRef, useState } from '@wordpress/element';
import { CircleAlert, CircleCheck, LoaderCircle, RefreshCw, Square } from 'lucide-react';
import { OverlayScrollBox } from '../../../admin/ui/scrollbar';
import { WcModalDialog, joinClasses, requestErrorMessage, responseMessage, sendAjax, useSmoothHeight } from './modal-shell';

function normalizeProducts(session) {
    if (Array.isArray(session?.products) && session.products.length > 0) {
        return session.products
            .map(item => ({
                id: Number(item?.id || 0),
                name: String(item?.name || '').trim(),
            }))
            .filter(item => item.id > 0);
    }
    const ids = Array.isArray(session?.productIds) ? session.productIds : [];
    return ids
        .map(id => ({ id: Number(id || 0), name: '' }))
        .filter(item => item.id > 0);
}

export function VariationSplitModal({ session, onClose }) {
    const open = Boolean(session);
    const lastSessionRef = useRef(null);
    if (session) lastSessionRef.current = session;
    const displaySession = session || lastSessionRef.current;

    const products = useMemo(() => normalizeProducts(displaySession), [displaySession]);
    const total = products.length;

    const [phase, setPhase] = useState('ready'); // 'empty' | 'ready' | 'running' | 'stopped' | 'done'
    const [stopping, setStopping] = useState(false);
    const [processed, setProcessed] = useState(0);
    const [itemsState, setItemsState] = useState([]);

    const sessionRef = useRef(session);
    sessionRef.current = session;
    const stopFlagRef = useRef(false);
    const activeReqRef = useRef(null);
    const listViewportRef = useRef(null);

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
        const nextProducts = normalizeProducts(session);
        setProcessed(0);
        setStopping(false);
        setItemsState(nextProducts.map(item => ({
            id: item.id,
            name: item.name,
            status: 'pending',
            message: '',
            errors: [],
        })));
        setPhase(nextProducts.length > 0 ? 'ready' : 'empty');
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

    const updateItem = useCallback((index, patch) => {
        setItemsState(prev => prev.map((item, i) => (i === index ? { ...item, ...patch } : item)));
    }, []);

    const handleStart = async () => {
        const curSession = sessionRef.current;
        if (!curSession || phase !== 'ready' || !total) return;

        const queue = normalizeProducts(curSession);
        stopFlagRef.current = false;
        setStopping(false);
        setPhase('running');
        setProcessed(0);
        setItemsState(queue.map(item => ({
            id: item.id,
            name: item.name,
            status: 'pending',
            message: '',
            errors: [],
        })));

        let completedCount = 0;

        for (let i = 0; i < queue.length; i += 1) {
            if (stopFlagRef.current || sessionRef.current?.id !== curSession.id) {
                break;
            }
            const item = queue[i];
            updateItem(i, { status: 'running', message: '正在拆分…', errors: [] });

            // Scroll active row into view smoothly when list overflows
            window.requestAnimationFrame(() => {
                const vp = listViewportRef.current;
                const activeRow = vp?.querySelector(`[data-split-item="${item.id}"]`);
                if (activeRow && typeof activeRow.scrollIntoView === 'function') {
                    activeRow.scrollIntoView({ block: 'nearest' });
                }
            });

            const req = sendAjax({
                url: curSession.config.ajaxurl,
                timeout: 120000,
                data: {
                    action: curSession.config.action,
                    nonce: curSession.config.nonce,
                    product_id: item.id,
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
                const errs = Array.isArray(data.errors) ? data.errors.filter(Boolean) : [];
                updateItem(i, {
                    status: errs.length > 0 ? 'warn' : 'success',
                    message: data.message || '处理完成',
                    errors: errs,
                });
            } else if (!res.aborted) {
                const errMsg = res.ok
                    ? responseMessage(res.resp, '未知错误')
                    : requestErrorMessage(res.xhr, res.status, '请求失败');
                updateItem(i, {
                    status: 'error',
                    message: errMsg,
                    errors: [],
                });
            }

            completedCount += 1;
            setProcessed(completedCount);

            if (stopFlagRef.current) {
                setStopping(false);
                setPhase('stopped');
                return;
            }
        }

        if (sessionRef.current?.id !== curSession.id) return;

        setStopping(false);
        setPhase(stopFlagRef.current ? 'stopped' : 'done');
    };

    const handleStop = () => {
        if (phase !== 'running' || stopping) return;
        stopFlagRef.current = true;
        setStopping(true);
    };

    const pct = total > 0 ? Math.round((processed / total) * 100) : 0;
    const isRunning = phase === 'running';
    const isFinished = phase === 'done' || phase === 'stopped';
    const hasStarted = phase !== 'ready' && phase !== 'empty';
    const failCount = useMemo(
        () => itemsState.filter(it => it.status === 'error').length,
        [itemsState]
    );

    const splitStackHeightRef = useSmoothHeight(
        `${phase}|${itemsState.length}|${processed}`,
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
                            disabled={stopping}
                            onClick={handleStop}
                        >
                            {stopping
                                ? <LoaderCircle size={13} strokeWidth={2} className="oyiso-wc-spinner" aria-hidden="true" />
                                : <Square size={12} strokeWidth={2.2} aria-hidden="true" />}
                            {stopping ? '正在停止…' : '停止'}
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
                                    开始拆分 ({total})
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
                    {!hasStarted ? (
                        <p className="oyiso-wc-modal-desc">
                            即将拆分 {total} 个产品（仅可变产品会被处理）。
                        </p>
                    ) : (
                        <div className="oyiso-wc-split-progress-card">
                            <div className="oyiso-wc-split-progress-meta">
                                <span className="oyiso-wc-split-progress-status">
                                    {phase === 'running' ? (
                                        <>
                                            <LoaderCircle size={14} strokeWidth={2} className="oyiso-wc-spinner" aria-hidden="true" />
                                            <span>{stopping ? '等待当前项完成后停止…' : '正在拆分…'}</span>
                                        </>
                                    ) : phase === 'done' ? (
                                        <>
                                            <CircleCheck size={14} strokeWidth={2} color={failCount > 0 ? '#d97706' : '#16a34a'} aria-hidden="true" />
                                            <span>{failCount > 0 ? `处理完成（${failCount} 项失败）` : '全部完成'}</span>
                                        </>
                                    ) : (
                                        <>
                                            <CircleAlert size={14} strokeWidth={2} color="#d97706" aria-hidden="true" />
                                            <span>已手动停止</span>
                                        </>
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
                                        phase === 'done' && (failCount > 0 ? 'is-stopped' : 'is-done'),
                                        phase === 'stopped' && 'is-stopped'
                                    )}
                                    style={{ width: `${pct}%` }}
                                />
                            </div>
                        </div>
                    )}

                    <OverlayScrollBox
                        className="oyiso-wc-split-queue-box"
                        viewportClassName="oyiso-wc-split-queue-viewport"
                        viewportRef={listViewportRef}
                    >
                        <div className="oyiso-wc-split-queue-list" role="log" aria-live="polite">
                            {itemsState.map(item => (
                                <div
                                    key={item.id}
                                    data-split-item={item.id}
                                    className={joinClasses(
                                        'oyiso-wc-split-queue-item',
                                        item.status === 'running' && 'is-running',
                                        item.status === 'success' && 'is-success',
                                        item.status === 'warn' && 'is-warn',
                                        item.status === 'error' && 'is-error'
                                    )}
                                >
                                    <span className="oyiso-wc-split-item-icon" aria-hidden="true">
                                        {item.status === 'running' ? (
                                            <LoaderCircle size={13.5} strokeWidth={2.1} className="oyiso-wc-spinner" />
                                        ) : item.status === 'success' ? (
                                            <CircleCheck size={14} strokeWidth={2} />
                                        ) : item.status === 'warn' || item.status === 'error' ? (
                                            <CircleAlert size={14} strokeWidth={2} />
                                        ) : (
                                            <span className="oyiso-wc-split-item-dot" />
                                        )}
                                    </span>
                                    <div className="oyiso-wc-split-item-body">
                                        <div className="oyiso-wc-split-item-head">
                                            <span className="oyiso-wc-split-item-name">
                                                {item.name || `产品 #${item.id}`}
                                            </span>
                                            <span className="oyiso-wc-split-item-id">#{item.id}</span>
                                        </div>
                                        {item.message ? (
                                            <div className="oyiso-wc-split-item-msg">{item.message}</div>
                                        ) : null}
                                        {item.errors.length > 0 ? (
                                            <div className="oyiso-wc-split-item-errors">
                                                {item.errors.map((err, idx) => (
                                                    <div key={idx} className="oyiso-wc-split-item-err">{err}</div>
                                                ))}
                                            </div>
                                        ) : null}
                                    </div>
                                </div>
                            ))}
                        </div>
                    </OverlayScrollBox>
                </div>
            )}
        </WcModalDialog>
    );
}
