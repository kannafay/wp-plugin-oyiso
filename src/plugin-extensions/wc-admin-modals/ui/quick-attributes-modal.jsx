import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from '@wordpress/element';
import { Check, CircleAlert, ListChecks, LoaderCircle, Plus, RefreshCw, Search, X } from 'lucide-react';
import { OverlayScrollBox } from '../../../admin/ui/scrollbar';
import { SettingsSegmentedControl, useAnimatedTabPanels } from '../../../admin/ui/segmented-tabs';
import { WcCheckbox, WcModalDialog, joinClasses, requestErrorMessage, responseMessage, sendAjax, useSmoothHeight } from './modal-shell';

const PREVIEW_HINT = '输入后自动区分新建与复用项';
const PREVIEW_EMPTY_HINT = '未识别到有效属性值，请使用逗号、竖线或换行分隔';

function parseInputValues(raw) {
    const parts = String(raw || '').split(/[,，|\n\r]+/);
    const unique = [];
    const seen = new Set();
    for (const part of parts) {
        const trimmed = part.trim();
        if (!trimmed) continue;
        const key = trimmed.toLowerCase();
        if (seen.has(key)) continue;
        seen.add(key);
        unique.push(trimmed);
    }
    return unique;
}

function validTerms(terms) {
    return Array.isArray(terms) && terms.every(term => (
        term && /^[1-9]\d*$/.test(String(term.id)) && typeof term.name === 'string'
    ));
}

export function QuickAttributesModal({ session, onClose }) {
    const open = Boolean(session);
    const [tab, setTab] = useState('new');
    const [text, setText] = useState('');
    const [submitting, setSubmitting] = useState(false);
    const [preview, setPreview] = useState({ status: 'hint', data: null, message: PREVIEW_HINT });
    const [termsLoading, setTermsLoading] = useState(false);
    const [termsError, setTermsError] = useState('');
    const [terms, setTerms] = useState([]);
    const [selectedIds, setSelectedIds] = useState(() => new Set());
    const [search, setSearch] = useState('');
    const [existingError, setExistingError] = useState('');

    const textareaRef = useRef(null);
    const searchInputRef = useRef(null);
    const panelsWrapRef = useRef(null);
    const lastSessionRef = useRef(null);
    if (session) lastSessionRef.current = session;
    const displaySession = session || lastSessionRef.current;
    const sessionRef = useRef(session);
    sessionRef.current = session;
    const submittingRef = useRef(submitting);
    submittingRef.current = submitting;
    const tabRef = useRef(tab);
    tabRef.current = tab;
    const textRef = useRef(text);
    textRef.current = text;
    const previewRef = useRef(preview);
    previewRef.current = preview;
    const termsRef = useRef(terms);
    termsRef.current = terms;

    const cachedTermsRef = useRef(null);
    const cachedPreviewRef = useRef(null);
    const previewTimerRef = useRef(null);
    const requestsRef = useRef({ preview: null, terms: null, submit: null });

    const cancelRequest = useCallback(type => {
        const entry = requestsRef.current[type];
        requestsRef.current[type] = null;
        if (entry?.req) entry.req.abort();
    }, []);

    const cancelPreview = useCallback(() => {
        if (previewTimerRef.current) {
            clearTimeout(previewTimerRef.current.timerId);
            previewTimerRef.current = null;
        }
        cancelRequest('preview');
    }, [cancelRequest]);

    const resetAllWork = useCallback(() => {
        cancelPreview();
        cancelRequest('terms');
        cancelRequest('submit');
        cachedTermsRef.current = null;
        cachedPreviewRef.current = null;
    }, [cancelPreview, cancelRequest]);

    const runPreview = useCallback((rawValue, activeSession, { reuseCached = false } = {}) => {
        const curSession = activeSession || sessionRef.current;
        if (!curSession || submittingRef.current) {
            return;
        }
        const sessionId = curSession.id;
        const taxonomy = curSession.taxonomy;
        const raw = String(rawValue ?? textRef.current ?? '').trim();
        const parsed = parseInputValues(raw);
        if (!raw || !taxonomy) {
            cancelPreview();
            cachedPreviewRef.current = null;
            setPreview({ status: 'hint', data: null, message: PREVIEW_HINT });
            return;
        }
        if (!parsed.length) {
            cancelPreview();
            cachedPreviewRef.current = null;
            setPreview({ status: 'hint', data: null, message: PREVIEW_EMPTY_HINT });
            return;
        }

        if (reuseCached) {
            if (
                previewRef.current.status === 'active'
                && cachedPreviewRef.current
                && cachedPreviewRef.current.sessionId === sessionId
                && cachedPreviewRef.current.taxonomy === taxonomy
                && cachedPreviewRef.current.raw === raw
            ) {
                return;
            }
            const inFlightPreview = requestsRef.current.preview;
            if (
                inFlightPreview
                && inFlightPreview.sessionId === sessionId
                && inFlightPreview.taxonomy === taxonomy
                && inFlightPreview.raw === raw
            ) {
                return;
            }
            const pendingTimer = previewTimerRef.current;
            if (
                pendingTimer
                && pendingTimer.sessionId === sessionId
                && pendingTimer.taxonomy === taxonomy
                && pendingTimer.raw === raw
            ) {
                return;
            }
        }

        cancelPreview();
        cachedPreviewRef.current = null;
        setPreview({ status: 'loading', data: null, message: '正在解析属性值…' });
        const req = sendAjax({
            url: curSession.config.ajaxurl,
            timeout: 30000,
            data: {
                action: curSession.config.previewAction,
                nonce: curSession.config.nonce,
                taxonomy,
                values: raw,
            },
        });
        const entry = { req, sessionId, taxonomy, raw };
        requestsRef.current.preview = entry;

        req.promise.then(result => {
            if (requestsRef.current.preview !== entry || sessionRef.current?.id !== sessionId) {
                return;
            }
            requestsRef.current.preview = null;
            if (result.aborted) return;

            if (!result.ok) {
                setPreview({
                    status: 'error',
                    data: null,
                    message: requestErrorMessage(result.xhr, result.status, '预览失败，请重试。'),
                });
                return;
            }
            const resp = result.resp;
            if (!resp || !resp.success || !resp.data || !Array.isArray(resp.data.new_vals) || !validTerms(resp.data.existing)) {
                setPreview({
                    status: 'error',
                    data: null,
                    message: responseMessage(resp, '预览失败，请重试。'),
                });
                return;
            }
            cachedPreviewRef.current = { sessionId, taxonomy, raw };
            setPreview({ status: 'active', data: resp.data, message: '' });
        });
    }, [cancelPreview]);

    const fetchTerms = useCallback((activeSession, { force = false } = {}) => {
        const curSession = activeSession || sessionRef.current;
        if (!curSession?.taxonomy) return;

        const sessionId = curSession.id;
        const taxonomy = curSession.taxonomy;

        if (
            !force
            && cachedTermsRef.current
            && cachedTermsRef.current.sessionId === sessionId
            && cachedTermsRef.current.taxonomy === taxonomy
        ) {
            setTerms(cachedTermsRef.current.terms);
            setTermsLoading(false);
            setTermsError('');
            setExistingError('');
            return;
        }

        const inFlightTerms = requestsRef.current.terms;
        if (
            !force
            && inFlightTerms
            && inFlightTerms.sessionId === sessionId
            && inFlightTerms.taxonomy === taxonomy
        ) {
            return;
        }

        if (force) {
            cachedTermsRef.current = null;
            cachedPreviewRef.current = null;
            cancelPreview();
        }

        cancelRequest('terms');
        const hasExisting = force && termsRef.current.length > 0;
        setTermsLoading(true);
        setTermsError('');
        setExistingError('');
        if (!hasExisting) {
            setTerms([]);
        }

        const req = sendAjax({
            url: curSession.config.ajaxurl,
            timeout: 30000,
            data: {
                action: curSession.config.getTermsAction,
                nonce: curSession.config.nonce,
                taxonomy,
            },
        });
        const entry = { req, sessionId, taxonomy };
        requestsRef.current.terms = entry;

        req.promise.then(result => {
            if (requestsRef.current.terms !== entry || sessionRef.current?.id !== sessionId) {
                return;
            }
            requestsRef.current.terms = null;
            setTermsLoading(false);
            if (result.aborted) return;

            if (!result.ok) {
                const msg = requestErrorMessage(result.xhr, result.status, '获取失败，请重试。');
                if (hasExisting) setExistingError(msg);
                else setTermsError(msg);
                return;
            }
            const resp = result.resp;
            if (!resp || !resp.success || !resp.data || !validTerms(resp.data.terms)) {
                const msg = responseMessage(resp, '获取失败，请重试。');
                if (hasExisting) setExistingError(msg);
                else setTermsError(msg);
                return;
            }
            const nextTerms = resp.data.terms;
            const validIds = new Set(nextTerms.map(term => String(term.id)));
            cachedTermsRef.current = { sessionId, taxonomy, terms: nextTerms };
            setTerms(nextTerms);
            setSelectedIds(prev => {
                if (!prev.size) return prev;
                const next = new Set();
                prev.forEach(id => {
                    if (validIds.has(id)) next.add(id);
                });
                return next.size === prev.size ? prev : next;
            });
        });
    }, [cancelPreview, cancelRequest]);

    // Abort pending work on close while keeping visual state frozen through Base UI exit transition;
    // reset all UI fields before paint when a new modal session opens.
    useLayoutEffect(() => {
        resetAllWork();
        if (!session) {
            setSubmitting(false);
            submittingRef.current = false;
            return undefined;
        }
        setTab('new');
        tabRef.current = 'new';
        setText('');
        textRef.current = '';
        setSubmitting(false);
        submittingRef.current = false;
        setPreview({ status: 'hint', data: null, message: PREVIEW_HINT });
        setTermsLoading(false);
        setTermsError('');
        setTerms([]);
        setSelectedIds(new Set(
            Array.isArray(session.existingSelectedIds)
                ? session.existingSelectedIds.map(id => String(id))
                : []
        ));
        setSearch('');
        setExistingError('');

        const timer = window.setTimeout(() => {
            if (tabRef.current === 'new' && sessionRef.current) {
                textareaRef.current?.focus({ preventScroll: true });
            }
        }, 60);
        return () => clearTimeout(timer);
    }, [session?.id, resetAllWork]);

    const tabIndex = tab === 'existing' ? 1 : 0;
    const attachPanelsWrap = useAnimatedTabPanels({
        keyId: 'oyiso-wc-qa',
        active: tabIndex,
        panelsWrapRef,
        panelCount: 2,
        resetKey: displaySession?.id || 0,
    });

    useEffect(() => resetAllWork, [resetAllWork]);

    const handleClose = useCallback(() => {
        resetAllWork();
        setSubmitting(false);
        submittingRef.current = false;
        onClose?.();
    }, [resetAllWork, onClose]);

    const handleTabChange = useCallback(nextTab => {
        if (submittingRef.current || nextTab === tabRef.current) return;
        setTab(nextTab);
        tabRef.current = nextTab;
        setExistingError('');

        if (nextTab === 'existing') {
            fetchTerms(sessionRef.current);
            window.setTimeout(() => {
                if (tabRef.current === 'existing' && sessionRef.current) {
                    searchInputRef.current?.focus({ preventScroll: true });
                }
            }, 60);
        } else {
            runPreview(textRef.current, sessionRef.current, { reuseCached: true });
            window.setTimeout(() => {
                if (tabRef.current === 'new' && sessionRef.current) {
                    textareaRef.current?.focus({ preventScroll: true });
                }
            }, 60);
        }
    }, [fetchTerms, runPreview]);

    const handleTextChange = event => {
        const nextValue = event.target.value;
        setText(nextValue);
        textRef.current = nextValue;
        cachedPreviewRef.current = null;
        cancelPreview();
        const raw = nextValue.trim();
        if (!raw) {
            setPreview({ status: 'hint', data: null, message: PREVIEW_HINT });
            return;
        }
        if (!parseInputValues(raw).length) {
            setPreview({ status: 'hint', data: null, message: PREVIEW_EMPTY_HINT });
            return;
        }
        const curSession = sessionRef.current;
        if (!curSession?.taxonomy) return;
        const timerId = window.setTimeout(() => {
            previewTimerRef.current = null;
            runPreview(nextValue, sessionRef.current);
        }, 200);
        previewTimerRef.current = {
            timerId,
            sessionId: curSession.id,
            taxonomy: curSession.taxonomy,
            raw,
        };
    };

    const handleTextBlur = () => {
        if (previewTimerRef.current) {
            runPreview(textRef.current, sessionRef.current);
        }
    };

    const attachedIds = useMemo(() => {
        const ids = displaySession?.existingSelectedIds;
        if (!Array.isArray(ids) || !ids.length) return new Set();
        return new Set(ids.map(id => String(id)));
    }, [displaySession]);

    const parsedValues = useMemo(() => parseInputValues(text), [text]);

    const filteredTerms = useMemo(() => {
        const q = search.trim().toLowerCase();
        if (!q) return terms;
        return terms.filter(term => term.name.toLowerCase().includes(q));
    }, [terms, search]);

    const selectedFilteredCount = useMemo(
        () => filteredTerms.reduce((count, term) => count + (selectedIds.has(String(term.id)) ? 1 : 0), 0),
        [filteredTerms, selectedIds]
    );

    const allFilteredSelected = filteredTerms.length > 0 && selectedFilteredCount === filteredTerms.length;

    const {
        addedCount,
        removedCount,
        selectedLoadedCount,
        initialLoadedCount,
    } = useMemo(() => {
        let added = 0;
        let removed = 0;
        let selectedLoaded = 0;
        let initialLoaded = 0;
        for (const term of terms) {
            const id = String(term.id);
            const wasAttached = attachedIds.has(id);
            const isSelected = selectedIds.has(id);
            if (wasAttached) initialLoaded += 1;
            if (isSelected) selectedLoaded += 1;
            if (isSelected && !wasAttached) added += 1;
            if (!isSelected && wasAttached) removed += 1;
        }
        return {
            addedCount: added,
            removedCount: removed,
            selectedLoadedCount: selectedLoaded,
            initialLoadedCount: initialLoaded,
        };
    }, [terms, attachedIds, selectedIds]);

    const toggleTerm = useCallback((termId, checked) => {
        const id = String(termId);
        setExistingError('');
        setSelectedIds(prev => {
            const next = new Set(prev);
            if (checked) next.add(id);
            else next.delete(id);
            return next;
        });
    }, []);

    const handleSelectAll = () => {
        setExistingError('');
        setSelectedIds(prev => {
            const next = new Set(prev);
            filteredTerms.forEach(term => next.add(String(term.id)));
            return next;
        });
    };

    const handleDeselectAll = () => {
        setExistingError('');
        if (!search.trim()) {
            setSelectedIds(new Set());
            return;
        }
        setSelectedIds(prev => {
            const next = new Set(prev);
            filteredTerms.forEach(term => next.delete(String(term.id)));
            return next;
        });
    };

    const handleSubmit = () => {
        const curSession = sessionRef.current;
        if (submittingRef.current || !curSession?.taxonomy) {
            return;
        }

        if (tabRef.current === 'existing') {
            if (!terms.length || (addedCount === 0 && removedCount === 0)) return;
            const chosen = terms.filter(term => selectedIds.has(String(term.id)));
            const replaceIds = terms.map(term => String(term.id));
            setSubmitting(true);
            submittingRef.current = true;
            setExistingError('');
            try {
                curSession.applyTerms(curSession.taxonomy, chosen, { replaceIds });
                handleClose();
            } catch {
                setExistingError('更新属性选项失败，请重试。');
            } finally {
                setSubmitting(false);
                submittingRef.current = false;
            }
            return;
        }

        const raw = String(textRef.current || '').trim();
        if (!parseInputValues(raw).length) return;

        cancelPreview();
        setSubmitting(true);
        submittingRef.current = true;
        const sessionId = curSession.id;
        const taxonomy = curSession.taxonomy;

        const req = sendAjax({
            url: curSession.config.ajaxurl,
            timeout: 30000,
            data: {
                action: curSession.config.action,
                nonce: curSession.config.nonce,
                taxonomy,
                values: raw,
            },
        });
        const entry = { req, sessionId };
        requestsRef.current.submit = entry;

        req.promise.then(result => {
            if (requestsRef.current.submit !== entry || sessionRef.current?.id !== sessionId) {
                return;
            }
            requestsRef.current.submit = null;
            if (result.aborted) {
                setSubmitting(false);
                submittingRef.current = false;
                return;
            }

            if (!result.ok) {
                setPreview({
                    status: 'error',
                    data: null,
                    message: requestErrorMessage(result.xhr, result.status, '请求失败，请重试。'),
                });
                setSubmitting(false);
                submittingRef.current = false;
                return;
            }

            const resp = result.resp;
            if (!resp || !resp.success || !resp.data || !validTerms(resp.data.terms) || !resp.data.terms.length) {
                setPreview({
                    status: 'error',
                    data: null,
                    message: responseMessage(resp, '未获取到有效的属性值，请重试。'),
                });
                setSubmitting(false);
                submittingRef.current = false;
                return;
            }

            try {
                curSession.applyTerms(taxonomy, resp.data.terms);
                handleClose();
            } catch {
                setPreview({
                    status: 'error',
                    data: null,
                    message: '更新属性选项失败，请重试。',
                });
                setSubmitting(false);
                submittingRef.current = false;
            }
        });
    };

    const tabItems = useMemo(() => [
        {
            value: 'new',
            label: '新增',
            icon: <Plus size={14} strokeWidth={2} aria-hidden="true" />,
            disabled: submitting,
            itemProps: { className: 'oyiso-qa-tab', 'data-tab': 'new' },
        },
        {
            value: 'existing',
            label: '选择已有',
            icon: <ListChecks size={14} strokeWidth={2} aria-hidden="true" />,
            disabled: submitting,
            itemProps: { className: 'oyiso-qa-tab', 'data-tab': 'existing' },
        },
    ], [submitting]);

    const previewClassName = joinClasses(
        'oyiso-wc-qa-preview',
        preview.status === 'hint' && 'oyiso-qa-preview-hint',
        preview.status === 'loading' && 'oyiso-qa-preview-loading',
        preview.status === 'active' && 'oyiso-qa-preview-active',
        preview.status === 'error' && 'oyiso-qa-preview-error'
    );

    const hasExistingChanges = addedCount > 0 || removedCount > 0;
    const canSubmit = tab === 'existing'
        ? terms.length > 0 && hasExistingChanges
        : parsedValues.length > 0;
    const newTabCount = preview.status === 'active' && preview.data?.total > 0
        ? preview.data.total
        : parsedValues.length;
    let submitLabel;
    if (submitting) {
        submitLabel = tab === 'existing' ? '正在同步…' : '正在添加…';
    } else if (tab === 'existing') {
        if (addedCount > 0 && removedCount === 0) {
            submitLabel = `确定添加 (${addedCount})`;
        } else if (removedCount > 0 && addedCount === 0) {
            submitLabel = `确定移除 (${removedCount})`;
        } else if (addedCount > 0 && removedCount > 0) {
            submitLabel = `确定同步 (${selectedLoadedCount})`;
        } else {
            submitLabel = initialLoadedCount > 0 ? '确定同步' : '确定添加';
        }
    } else {
        submitLabel = newTabCount > 0 ? `确定添加 (${newTabCount})` : '确定添加';
    }

    const previewHeightKey = `${preview.status}|${preview.message}|${preview.data?.total || 0}|${preview.data?.new_vals?.join(',') || ''}|${preview.data?.existing?.map(item => item.name).join(',') || ''}`;
    const previewHeightRef = useSmoothHeight(previewHeightKey, {
        resetKey: displaySession?.id || 0,
        enabled: tab === 'new',
    });

    const title = displaySession
        ? `快速添加属性值 - ${displaySession.label || displaySession.taxonomy}`
        : '快速添加属性值';

    return (
        <WcModalDialog
            open={open}
            onRequestClose={handleClose}
            title={title}
            size="lg"
            id="oyiso-qa-modal"
            className="oyiso-wc-qa-dialog"
            footer={(
                <>
                    <button
                        type="button"
                        className="oyiso-wc-btn oyiso-qa-modal-cancel"
                        onClick={handleClose}
                    >
                        取消
                    </button>
                    <button
                        type="button"
                        className="oyiso-wc-btn oyiso-wc-btn--primary oyiso-qa-modal-do"
                        disabled={submitting || !canSubmit}
                        onClick={handleSubmit}
                    >
                        {submitting ? (
                            <LoaderCircle size={14} strokeWidth={2} className="oyiso-wc-spinner oyiso-qa-modal-spinner is-active" aria-hidden="true" />
                        ) : null}
                        {submitLabel}
                    </button>
                </>
            )}
        >
            <div className="oyiso-wc-qa-stack">
                <SettingsSegmentedControl
                    items={tabItems}
                    value={tab}
                    onValueChange={handleTabChange}
                    ariaLabel="添加属性值方式"
                />

                <div
                    ref={attachPanelsWrap}
                    className="oyiso-settings-tab-panels"
                    data-settings-tab-panels="oyiso-wc-qa"
                >
                    <div
                        className="oyiso-settings-tab-content"
                        role="tabpanel"
                        data-settings-tab="oyiso-wc-qa"
                        data-tab-index={0}
                    >
                        <div className="oyiso-wc-qa-stack">
                            <p className="oyiso-wc-modal-desc">粘贴属性值，支持逗号（含中文逗号）、竖线（|）或换行分隔。</p>
                            <textarea
                                ref={textareaRef}
                                id="oyiso-qa-modal-textarea"
                                className="oyiso-wc-textarea"
                                rows={6}
                                value={text}
                                disabled={submitting}
                                placeholder={'例：\n红色,蓝色\n绿色|黑色\n白色'}
                                onChange={handleTextChange}
                                onBlur={handleTextBlur}
                                onKeyDown={event => {
                                    if ((event.ctrlKey || event.metaKey) && event.key === 'Enter' && !submittingRef.current && parseInputValues(textRef.current).length > 0) {
                                        event.preventDefault();
                                        handleSubmit();
                                    }
                                }}
                            />
                            <div ref={previewHeightRef} id="oyiso-qa-modal-preview" className={previewClassName} role="status" aria-live="polite">
                                {preview.status === 'loading' ? (
                                    <div className="oyiso-wc-qa-preview-state">
                                        <LoaderCircle size={13.5} strokeWidth={2} className="oyiso-wc-spinner" aria-hidden="true" />
                                        <span>{preview.message || '正在解析属性值…'}</span>
                                    </div>
                                ) : preview.status === 'active' && preview.data ? (
                                    <div className="oyiso-wc-qa-preview-card">
                                        <div className="oyiso-wc-qa-preview-bar">
                                            <div className="oyiso-wc-qa-preview-stats">
                                                {preview.data.new_vals.length > 0 ? (
                                                    <span className="oyiso-wc-qa-preview-stat is-new">
                                                        <span className="oyiso-wc-qa-preview-dot" aria-hidden="true" />
                                                        <span>新建 <strong>{preview.data.new_vals.length}</strong> 个</span>
                                                    </span>
                                                ) : null}
                                                {preview.data.existing.length > 0 ? (
                                                    <span className="oyiso-wc-qa-preview-stat is-reuse">
                                                        <span className="oyiso-wc-qa-preview-dot" aria-hidden="true" />
                                                        <span>复用 <strong>{preview.data.existing.length}</strong> 个</span>
                                                    </span>
                                                ) : null}
                                            </div>
                                            <span className="oyiso-wc-qa-preview-total">共 {preview.data.total} 个</span>
                                        </div>
                                        {(preview.data.new_vals.length > 0 || preview.data.existing.length > 0) ? (
                                            <OverlayScrollBox
                                                className="oyiso-wc-qa-preview-scroll"
                                                viewportClassName="oyiso-wc-qa-preview-viewport"
                                                contentClassName="oyiso-wc-qa-preview-chips"
                                            >
                                                {preview.data.new_vals.map((val, index) => (
                                                    <span key={`new:${val}:${index}`} className="oyiso-wc-qa-chip is-new" title={`将新建：${val}`}>
                                                        <Plus size={11} strokeWidth={2.5} className="oyiso-wc-qa-chip-icon" aria-hidden="true" />
                                                        <span className="oyiso-wc-qa-chip-label">{val}</span>
                                                    </span>
                                                ))}
                                                {preview.data.existing.map(item => (
                                                    <span
                                                        key={`reuse:${item.id}`}
                                                        className="oyiso-wc-qa-chip is-reuse"
                                                        title={attachedIds.has(String(item.id)) ? `当前产品已添加：${item.name}` : `复用已有：${item.name}`}
                                                    >
                                                        <Check size={11} strokeWidth={2.3} className="oyiso-wc-qa-chip-icon" aria-hidden="true" />
                                                        <span className="oyiso-wc-qa-chip-label">{item.name}</span>
                                                    </span>
                                                ))}
                                            </OverlayScrollBox>
                                        ) : null}
                                    </div>
                                ) : preview.status === 'error' ? (
                                    <div className="oyiso-wc-qa-preview-state is-error">
                                        <CircleAlert size={14} strokeWidth={2} className="oyiso-wc-qa-preview-state-icon" aria-hidden="true" />
                                        <span className="oyiso-wc-qa-preview-error-text">{preview.message}</span>
                                        {!submitting && parsedValues.length > 0 ? (
                                            <button
                                                type="button"
                                                className="oyiso-wc-btn oyiso-wc-btn--sm oyiso-wc-qa-retry-btn"
                                                onClick={() => runPreview(textRef.current, sessionRef.current)}
                                            >
                                                重试
                                            </button>
                                        ) : null}
                                    </div>
                                ) : (
                                    <div className="oyiso-wc-qa-preview-state">
                                        <span>{preview.message}</span>
                                    </div>
                                )}
                            </div>
                        </div>
                    </div>

                    <div
                        className="oyiso-settings-tab-content"
                        role="tabpanel"
                        data-settings-tab="oyiso-wc-qa"
                        data-tab-index={1}
                    >
                        <div className="oyiso-wc-qa-stack">
                            <p className="oyiso-wc-modal-desc">勾选需要的属性值，确认后同步到当前产品。</p>
                            <div className="oyiso-wc-search-wrap">
                                <Search size={14} strokeWidth={2} className="oyiso-wc-search-icon" aria-hidden="true" />
                                <input
                                    ref={searchInputRef}
                                    type="text"
                                    className="oyiso-wc-input oyiso-wc-search-input oyiso-qa-term-search"
                                    value={search}
                                    placeholder="搜索属性值…"
                                    aria-label="搜索属性值"
                                    disabled={submitting}
                                    onChange={event => setSearch(event.target.value)}
                                    onKeyDown={event => {
                                        if (event.key === 'Escape' && search) {
                                            event.preventDefault();
                                            event.stopPropagation();
                                            setSearch('');
                                        }
                                    }}
                                />
                                {search ? (
                                    <button
                                        type="button"
                                        className="oyiso-wc-search-clear"
                                        aria-label="清除搜索"
                                        onClick={() => setSearch('')}
                                    >
                                        <X size={12.5} strokeWidth={2} aria-hidden="true" />
                                    </button>
                                ) : null}
                            </div>
                            <div className="oyiso-wc-qa-toolbar">
                                <button
                                    type="button"
                                    className="oyiso-wc-btn oyiso-wc-btn--sm oyiso-qa-select-all"
                                    disabled={submitting || termsLoading || !filteredTerms.length || allFilteredSelected}
                                    onClick={handleSelectAll}
                                >
                                    全选
                                </button>
                                <button
                                    type="button"
                                    className="oyiso-wc-btn oyiso-wc-btn--sm oyiso-qa-deselect-all"
                                    disabled={submitting || termsLoading || selectedFilteredCount === 0}
                                    onClick={handleDeselectAll}
                                >
                                    取消全选
                                </button>
                                <button
                                    type="button"
                                    className="oyiso-wc-btn oyiso-wc-btn--sm oyiso-qa-refresh"
                                    disabled={submitting || termsLoading}
                                    onClick={() => fetchTerms(sessionRef.current, { force: true })}
                                >
                                    <RefreshCw size={12.5} strokeWidth={2} className={termsLoading ? 'oyiso-wc-spinner' : undefined} aria-hidden="true" />
                                    刷新
                                </button>
                                <span className={joinClasses('oyiso-wc-qa-count oyiso-qa-term-count', existingError && 'is-error')}>
                                    {existingError
                                        ? existingError
                                        : termsLoading && !terms.length
                                            ? ''
                                            : selectedLoadedCount > 0
                                                ? `已选 ${selectedLoadedCount} / 共 ${terms.length} 个`
                                                : `共 ${terms.length} 个`}
                                </span>
                            </div>
                            <OverlayScrollBox
                                className={joinClasses(
                                    'oyiso-wc-qa-list-box oyiso-qa-term-list',
                                    termsLoading && terms.length > 0 && 'is-refreshing'
                                )}
                                viewportClassName="oyiso-wc-qa-list-viewport"
                                contentClassName="oyiso-wc-qa-list-content"
                                aria-busy={termsLoading ? 'true' : undefined}
                            >
                                {termsLoading && !terms.length ? (
                                    <div className="oyiso-wc-qa-empty">
                                        <LoaderCircle size={18} strokeWidth={2} className="oyiso-wc-spinner" aria-hidden="true" />
                                        <span>正在加载属性值…</span>
                                    </div>
                                ) : termsError ? (
                                    <div className="oyiso-wc-qa-empty is-error oyiso-qa-no-terms">
                                        <CircleAlert size={18} strokeWidth={1.9} aria-hidden="true" />
                                        <span>{termsError}</span>
                                        <button
                                            type="button"
                                            className="oyiso-wc-btn oyiso-wc-btn--sm"
                                            disabled={submitting || termsLoading}
                                            onClick={() => fetchTerms(sessionRef.current, { force: true })}
                                        >
                                            重试
                                        </button>
                                    </div>
                                ) : !terms.length ? (
                                    <div className="oyiso-wc-qa-empty oyiso-qa-no-terms">该属性下暂无值</div>
                                ) : !filteredTerms.length ? (
                                    <div className="oyiso-wc-qa-empty oyiso-qa-no-terms">
                                        <span>没有匹配的属性值</span>
                                        <button
                                            type="button"
                                            className="oyiso-wc-btn oyiso-wc-btn--sm"
                                            onClick={() => {
                                                setSearch('');
                                                searchInputRef.current?.focus({ preventScroll: true });
                                            }}
                                        >
                                            清空搜索
                                        </button>
                                    </div>
                                ) : (
                                    filteredTerms.map(term => {
                                        const id = String(term.id);
                                        const checked = selectedIds.has(id);
                                        return (
                                            <label
                                                key={id}
                                                className={joinClasses(
                                                    'oyiso-wc-qa-term-item oyiso-qa-term-item',
                                                    checked && 'is-selected'
                                                )}
                                            >
                                                <WcCheckbox
                                                    className="oyiso-qa-term-check"
                                                    checked={checked}
                                                    disabled={submitting}
                                                    onCheckedChange={nextChecked => toggleTerm(id, Boolean(nextChecked))}
                                                />
                                                <span className="oyiso-wc-qa-term-name" title={term.name}>{term.name}</span>
                                            </label>
                                        );
                                    })
                                )}
                            </OverlayScrollBox>
                        </div>
                    </div>
                </div>
            </div>
        </WcModalDialog>
    );
}
