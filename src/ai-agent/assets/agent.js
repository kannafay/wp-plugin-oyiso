(() => {
    'use strict';

    const config = window.oyisoAgent;
    const shell = window.oyisoAgentShell;
    const views = window.oyisoAgentViews;
    const panel = document.getElementById('oyiso-agent-panel');
    const launcher = document.getElementById('oyiso-agent-launcher');
    const launcherWrapper = document.getElementById('oyiso-agent-launcher-wrap');
    const toolbarItem = document.getElementById('wp-admin-bar-oyiso-agent');
    const toolbarTrigger = toolbarItem?.querySelector('a');
    const toolbarMenu = document.querySelector('#wp-admin-bar-oyiso > a');
    const chat = document.getElementById('oyiso-agent-chat');
    if (!config || !shell || !views || !panel || !launcher || !launcherWrapper || !chat) return;

    const $ = (selector, root = panel) => root?.querySelector(selector);
    const prompt = $('#oyiso-agent-prompt');
    const messages = $('[data-agent-messages]');
    const scroll = $('.oyiso-agent-scroll');
    const panelHistory = $('#oyiso-agent-panel-history');
    const historyDismiss = $('[data-agent-history-dismiss]');
    const historyToggle = $('[data-agent-history-toggle]');
    const sheetBackdrop = document.getElementById('oyiso-agent-sheet-backdrop');
    const dialogs = window.oyisoAgentDialogs;
    let productConfirmation;
    let refillConfirmation;
    let answerConfirmation;
    const statuses = { queued: '等待执行', running: '执行中', waiting: '等待确认', awaiting_input: '等待补充', blocked: '无法继续', completed: '已完成', failed: '执行失败', cancelled: '已取消' };
    const storageKey = `oyiso-agent:${config.user}:${new URL(config.url).pathname}`;
    const changing = new Set();
    let history;
    let composer;
    let deleting = false;
    let refreshing = false;
    let selectedModel = '';
    const liveRuns = new Map();
    const liveOwners = new Map();
    const runCache = new Map();
    const runCacheLimit = 15;
    const runCacheKey = storageKey + ':run-cache';
    let runCacheHydrated = false;
    let sendSequence = 0;
    const drafts = new Map();
    const modelDrafts = new Map();
    const recoveredFailures = new Set();
    let run = null;
    let runId = 0;
    let timer;
    let sending = false;
    let sendingDraft;
    let pendingExecution = false;
    const cancelling = new Set();
    let composing = false;
    const stepping = new Set();
    let loading = false;
    let pollRevision = 0;
    let pollController;
    const streamControllers = new Map();
    let savedScroll = null;
    function trackStream(id, controller) {
        if (!id) return;
        let set = streamControllers.get(id);
        if (!set) { set = new Set(); streamControllers.set(id, set); }
        set.add(controller);
    }
    function untrackStream(id, controller) {
        const set = streamControllers.get(id);
        if (!set) return;
        set.delete(controller);
        if (!set.size) streamControllers.delete(id);
    }
    function abortStreams(id) {
        const set = streamControllers.get(id);
        if (!set) return;
        streamControllers.delete(id);
        set.forEach(controller => controller.abort());
    }
    let version = '';
    let conversationVersion = '';
    let panelOpen = false;
    let openedFromToolbar = false;
    let cancelPanelMotion;
    let cancelFullscreenMotion;
    let cancelHistoryMotion;
    let fullscreen = false;
    let fullscreenPreviousFloating = false;
    const messageView = views.mountMessages(messages, {
        paint: paintMessage,
        getComposer: () => composer,
        onAction: messageAction,
        onSaveEdit: (pending, value) => reviseMessage(pending, 'edit', value),
        onCancelEdit: () => closeMessageEditor(),
        onExample: text => {
            if (prompt.disabled) return;
            prompt.value = text;
            rememberDraft();
            composer?.resize();
            prompt.focus();
        },
    });
    const renderProposals = views.mountProposals($('[data-agent-changes]'), messages, {
        applyChange, applyContent, confirmProductTrash, requestEditorFill, regenerate, decidePermission, answerQuestion,
    });

    function store(key, value) {
        try { localStorage.setItem(storageKey + key, value); } catch { /* Storage is optional. */ }
    }

    function hydrateRunCache() {
        if (runCacheHydrated) return;
        runCacheHydrated = true;
        try {
            const raw = JSON.parse(sessionStorage.getItem(runCacheKey) || '[]');
            if (!Array.isArray(raw)) return;
            for (const entry of raw) {
                if (Array.isArray(entry) && Number.isSafeInteger(entry[0]) && entry[0] > 0 && entry[1] && Array.isArray(entry[1].conversation)) {
                    runCache.set(entry[0], entry[1]);
                }
            }
        } catch { /* Storage is optional. */ }
    }

    function persistRunCache() {
        try {
            const entries = [...runCache.entries()].slice(-runCacheLimit);
            while (entries.length) {
                try {
                    sessionStorage.setItem(runCacheKey, JSON.stringify(entries));
                    return;
                } catch {
                    entries.shift();
                }
            }
            sessionStorage.removeItem(runCacheKey);
        } catch { /* Storage is optional. */ }
    }

    function loadCachedRun(id) {
        if (!Number.isSafeInteger(id) || id <= 0) return null;
        hydrateRunCache();
        const cached = runCache.get(id) || null;
        if (cached) {
            runCache.delete(id);
            runCache.set(id, cached);
        }
        return cached;
    }

    function cacheRun(next) {
        if (!next || !Number.isSafeInteger(next.id) || next.id <= 0 || !Array.isArray(next.conversation)) return;
        hydrateRunCache();
        const snapshot = next.partial ? { ...next, partial: null } : next;
        runCache.delete(next.id);
        runCache.set(next.id, snapshot);
        while (runCache.size > runCacheLimit) runCache.delete(runCache.keys().next().value);
        persistRunCache();
    }

    function dropCachedRun(id) {
        hydrateRunCache();
        if (!runCache.delete(id)) return;
        persistRunCache();
    }

    function alignContent() {
        const width = `${Math.max(0, scroll.offsetWidth - scroll.clientWidth)}px`;
        if (panel.style.getPropertyValue('--oyiso-agent-scrollbar') !== width) panel.style.setProperty('--oyiso-agent-scrollbar', width);
    }
    function syncLayout() {
        panel.dispatchEvent(new Event('oyiso-agent-layout-sync'));
    }
    window.addEventListener('resize', alignContent);
    window.addEventListener('resize', updateLayoutControls);
    panel.addEventListener('oyiso-agent-layout-sync', alignContent);
    panel.addEventListener('oyiso-agent-layout-sync', updateLayoutControls);
    if (window.ResizeObserver) new ResizeObserver(alignContent).observe(scroll);

    function syncModelSelection() {
        const label = config.models?.[selectedModel] ?? (selectedModel ? '原模型已不可用，请重新选择' : '暂无可用模型');
        shell.update({ selectedModel, modelLabel: label });
    }

    function populateModels(choices = config.models || {}, selected = selectedModel) {
        config.models = Object.fromEntries(Object.entries(choices).filter(([id, name]) => id.includes('|') && typeof name === 'string'));
        const groups = new Map();
        for (const [id, label] of Object.entries(config.models)) {
            const separator = id.indexOf('|');
            const connection = id.slice(0, separator);
            const name = id.slice(separator + 1);
            if (!groups.has(connection)) {
                const suffix = ' / ' + name;
                groups.set(connection, { id: connection, label: label.endsWith(suffix) ? label.slice(0, -suffix.length) : label, options: [] });
            }
            groups.get(connection).options.push({ id, name });
        }
        selectedModel = selected || Object.keys(config.models)[0] || '';
        shell.update({ modelGroups: [...groups.values()], modelMenuOpen: false });
        syncModelSelection();
    }

    function selectModel(selection) {
        if (shell.getSnapshot().modelDisabled || !Object.hasOwn(config.models || {}, selection)) return;
        selectedModel = selection;
        store(':model', selection);
        if (runId) {
            modelDrafts.set(runId, selection);
            store(':model:' + runId, selection);
        }
        syncModelSelection();
        controls();
    }

    function modelFor(id, fallback) {
        if (modelDrafts.has(id)) return modelDrafts.get(id);
        try { return localStorage.getItem(storageKey + ':model:' + id) || fallback; } catch { return fallback; }
    }

    function forgetModel(id) {
        modelDrafts.delete(id);
        try { localStorage.removeItem(storageKey + ':model:' + id); } catch { /* Storage is optional. */ }
    }

    function rememberDraft() {
        const text = sendingDraft?.id === runId ? sendingDraft.text : prompt.value;
        drafts.set(runId, text);
        try {
            sessionStorage.setItem(storageKey + ':draft', JSON.stringify({ id: runId, text }));
            if (text) sessionStorage.setItem(storageKey + ':draft:' + runId, text);
            else sessionStorage.removeItem(storageKey + ':draft:' + runId);
        } catch { /* Storage is optional. */ }
    }

    function draftFor(id) {
        if (drafts.has(id)) return drafts.get(id);
        try {
            const saved = sessionStorage.getItem(storageKey + ':draft:' + id);
            if (saved !== null) return saved.slice(0, 4000);
            const legacy = JSON.parse(sessionStorage.getItem(storageKey + ':draft') || 'null');
            if (legacy?.id === id && typeof legacy.text === 'string') return legacy.text.slice(0, 4000);
        } catch { /* Storage is optional. */ }
        return '';
    }

    function forgetDraft(id) {
        drafts.delete(id);
        forgetModel(id);
        composer?.clear(id);
        try { sessionStorage.removeItem(storageKey + ':draft:' + id); } catch { /* Storage is optional. */ }
    }

    function finishHistoryMotion() {
        cancelHistoryMotion?.();
        cancelHistoryMotion = undefined;
        panel.removeAttribute('data-history-motion');
    }

    function setHistory(open, focus = true, animate = true) {
        const wasOpen = !panelHistory.hidden;
        const moving = animate && panelOpen && open !== wasOpen && !window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
        finishHistoryMotion();
        if (moving) {
            panel.setAttribute('data-history-motion', '');
            if (!open) panelHistory.getBoundingClientRect();
        }
        panelHistory.hidden = !open;
        panelHistory.toggleAttribute('inert', !open);
        shell.update({ historyOpen: open, modelMenuOpen: false });
        store(':history-open', open ? '1' : '0');
        syncHistory();
        if (moving) {
            const targetProp = panel.dataset.historyLayout === 'sidebar' ? 'inline-size' : 'translate';
            const ended = event => {
                if (event.target === panelHistory && event.propertyName === targetProp) finishHistoryMotion();
            };
            panelHistory.addEventListener('transitionend', ended);
            const timeout = setTimeout(finishHistoryMotion, 260);
            cancelHistoryMotion = () => { clearTimeout(timeout); panelHistory.removeEventListener('transitionend', ended); };
        }
        if (open) history?.reloadPanel();
        if (focus) (open ? $('[data-agent-history-back]') : historyToggle).focus({ preventScroll: true });
    }

    function syncHistory() {
        const overlay = !panelHistory.hidden && panel.dataset.historyLayout !== 'sidebar';
        const moveFocus = overlay && chat.contains(document.activeElement);
        chat.toggleAttribute('inert', overlay);
        historyDismiss.hidden = !overlay;
        if (moveFocus) $('[data-agent-history-back]').focus({ preventScroll: true });
    }

    function finishFullscreenMotion(syncGeometry = true) {
        cancelFullscreenMotion?.();
        cancelFullscreenMotion = undefined;
        panel.classList.remove('is-fullscreen-transitioning');
        if (syncGeometry) syncLayout();
    }

    function finishPanelMotion() {
        cancelPanelMotion?.();
        cancelPanelMotion = undefined;
        document.body.classList.remove('oyiso-agent-transitioning');
        panel.classList.remove('is-sheet-dragging', 'is-sheet-snapping');
        panel.style.removeProperty('transform');
        panel.style.removeProperty('--oyiso-agent-sheet-duration');
        if (sheetBackdrop) {
            sheetBackdrop.classList.remove('is-sheet-dragging', 'is-sheet-snapping');
            sheetBackdrop.style.removeProperty('opacity');
            sheetBackdrop.style.removeProperty('--oyiso-agent-sheet-duration');
            sheetBackdrop.hidden = !(panelOpen && panel.hasAttribute('data-agent-sheet'));
        }
        panel.hidden = !panelOpen;
        syncLayout();
    }

    function setPanel(open, focus = true, animate = true, motionOptions = null) {
        if (open && !config.enabled) return;
        const wasOpen = panelOpen;
        if (!open && wasOpen && !panel.hidden) {
            savedScroll = { id: runId, top: scroll.scrollTop, pinned: scroll.scrollHeight - scroll.scrollTop - scroll.clientHeight < 90 };
        }
        const sheet = panel.hasAttribute('data-agent-sheet');
        const fromDrag = Boolean(motionOptions?.fromDrag && !open && sheet);
        const moving = animate && open !== panelOpen && !window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
        finishHistoryMotion();
        if (cancelFullscreenMotion) finishFullscreenMotion(false);
        cancelPanelMotion?.();
        cancelPanelMotion = undefined;
        if (!fromDrag) {
            panel.classList.remove('is-sheet-dragging', 'is-sheet-snapping');
            panel.style.removeProperty('transform');
            panel.style.removeProperty('--oyiso-agent-sheet-duration');
            if (sheetBackdrop) {
                sheetBackdrop.classList.remove('is-sheet-dragging', 'is-sheet-snapping');
                sheetBackdrop.style.removeProperty('opacity');
                sheetBackdrop.style.removeProperty('--oyiso-agent-sheet-duration');
            }
        }
        if (moving) {
            panel.hidden = false;
            if (sheet && sheetBackdrop) sheetBackdrop.hidden = false;
            launcherWrapper.hidden = !config.enabled || !config.showLauncher;
            document.body.classList.add('oyiso-agent-transitioning');
            // Commit the starting position before changing the transition target.
            panel.getBoundingClientRect();
            sheetBackdrop?.getBoundingClientRect();
            launcherWrapper.getBoundingClientRect();
            if (fromDrag) {
                panel.style.removeProperty('transform');
                sheetBackdrop?.style.removeProperty('opacity');
            }
        } else if (fromDrag) {
            panel.style.removeProperty('transform');
            panel.style.removeProperty('--oyiso-agent-sheet-duration');
            sheetBackdrop?.style.removeProperty('opacity');
            sheetBackdrop?.style.removeProperty('--oyiso-agent-sheet-duration');
        }
        panelOpen = open;
        panel.toggleAttribute('inert', !open);
        panel.setAttribute('aria-hidden', String(!open));
        syncPanelModalSemantics();
        shell.update({ panelOpen: open, launcherMenuOpen: false, settingsOpen: false, modelMenuOpen: false });
        toolbarTrigger?.setAttribute('aria-expanded', String(open));
        document.body.classList.toggle('oyiso-agent-open', open);
        document.body.classList.toggle('oyiso-agent-sheet-open', open && sheet);
        store(':open', open ? '1' : '0');
        if (moving) {
            const ended = event => { if (event.target === panel && event.propertyName === 'transform') finishPanelMotion(); };
            panel.addEventListener('transitionend', ended);
            // Hidden tabs or interrupted transitions may not dispatch transitionend.
            const fallbackMs = sheet
                ? Math.max(200, (Number(motionOptions?.duration) || (open ? 360 : 280)) + 70)
                : 250;
            const timeout = setTimeout(finishPanelMotion, fallbackMs);
            cancelPanelMotion = () => { clearTimeout(timeout); panel.removeEventListener('transitionend', ended); };
            syncLayout();
        } else {
            finishPanelMotion();
        }
        if (open) {
            alignContent();
            composer.syncInset(false);
            if (focus) $('[data-agent-close]').focus({ preventScroll: true });
            if (runId > 0 && (!run || run.id !== runId)) {
                const cached = liveRuns.get(runId) || loadCachedRun(runId);
                if (cached) render(cached);
            } else if (!wasOpen && savedScroll && savedScroll.id === runId) {
                scroll.scrollTop = savedScroll.pinned ? scroll.scrollHeight : savedScroll.top;
            }
            savedScroll = null;
            poll();
            if (!wasOpen && !panelHistory.hidden) history?.reloadPanel();
        } else {
            clearTimeout(timer);
            pollRevision++;
            loading = false;
            refreshing = false;
            controls();
            rememberDraft();
            if (focus) {
                const target = openedFromToolbar || !config.showLauncher ? toolbarMenu || toolbarTrigger : launcher;
                target?.focus({ preventScroll: true });
            }
            openedFromToolbar = false;
        }
    }

    function syncLauncherToggles() {
        const detail = { showLauncher: config.showLauncher, enabled: config.enabled };
        shell.update(detail);
        document.dispatchEvent(new CustomEvent('oyiso-launcher-preference', { detail }));
    }

    function setLauncherVisible(visible, persist = true) {
        shell.update({ launcherMenuOpen: false });
        config.showLauncher = visible;
        syncLauncherToggles();
        if (persist) store(':launcher', visible ? '1' : '0');
        panel.dispatchEvent(new Event('oyiso-agent-launcher-visibility'));
    }

    function setLayout(floating) {
        if (fullscreen) setFullscreen(false, false);
        if (cancelPanelMotion) finishPanelMotion();
        if (cancelFullscreenMotion) finishFullscreenMotion(false);
        document.body.classList.toggle('oyiso-agent-floating', floating);
        store(':layout', floating ? 'floating' : 'docked');
        updateLayoutControls();
        syncLayout();
    }

    function setSide(left) {
        if (fullscreen) setFullscreen(false, false);
        if (cancelPanelMotion) finishPanelMotion();
        if (cancelFullscreenMotion) finishFullscreenMotion(false);
        document.body.classList.toggle('oyiso-agent-dock-left', left);
        store(':side', left ? 'left' : 'right');
        updateLayoutControls();
        syncLayout();
    }

    function setFullscreen(open, animate = true) {
        if (open === fullscreen || (open && !config.enabled)) return;
        if (cancelPanelMotion) finishPanelMotion();
        if (cancelFullscreenMotion) finishFullscreenMotion(false);
        const shouldAnimate = animate && panelOpen && !window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
        const fromRect = shouldAnimate ? panel.getBoundingClientRect() : null;
        const canAnimate = !!(fromRect && fromRect.width > 0 && fromRect.height > 0);
        if (open) fullscreenPreviousFloating = document.body.classList.contains('oyiso-agent-floating');
        fullscreen = open;
        document.body.classList.toggle('oyiso-agent-floating', open || fullscreenPreviousFloating);
        panel.toggleAttribute('data-agent-fullscreen', open);
        syncPanelModalSemantics();
        shell.update({ fullscreen: open });
        store(':fullscreen', open ? '1' : '0');
        updateLayoutControls();
        syncLayout();
        if (!canAnimate) return;
        const targetRect = panel.getBoundingClientRect();
        if (!(targetRect.width > 0 && targetRect.height > 0)) return;
        const applyRect = rect => Object.assign(panel.style, {
            left: `${Math.round(rect.left)}px`,
            top: `${Math.round(rect.top)}px`,
            width: `${Math.round(rect.width)}px`,
            height: `${Math.round(rect.height)}px`,
            right: 'auto',
            bottom: 'auto',
        });
        applyRect(fromRect);
        panel.getBoundingClientRect();
        panel.classList.add('is-fullscreen-transitioning');
        applyRect(targetRect);
        const ended = event => {
            if (event.target === panel && ['width', 'height', 'left', 'top'].includes(event.propertyName)) {
                finishFullscreenMotion();
            }
        };
        panel.addEventListener('transitionend', ended);
        const timeout = setTimeout(() => finishFullscreenMotion(), 260);
        cancelFullscreenMotion = () => {
            clearTimeout(timeout);
            panel.removeEventListener('transitionend', ended);
        };
    }

    function syncPanelModalSemantics() {
        const isModalSurface = panelOpen && (fullscreen || panel.hasAttribute('data-agent-sheet'));
        if (isModalSurface) {
            panel.setAttribute('role', 'dialog');
            panel.setAttribute('aria-modal', 'true');
        } else {
            panel.removeAttribute('role');
            panel.removeAttribute('aria-modal');
        }
    }

    document.addEventListener('keydown', event => {
        if (event.key !== 'Tab' || !panelOpen) return;
        if (!(fullscreen || panel.hasAttribute('data-agent-sheet'))) return;
        if (document.querySelector('.oyiso-confirm-popup, [role="alertdialog"], [data-oyiso-agent-preview-modal]:not([hidden])')) return;
        const focusables = Array.from(
            panel.querySelectorAll('a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])')
        ).filter(el => !el.hidden && el.offsetParent !== null);
        if (!focusables.length) return;
        const first = focusables[0];
        const last = focusables[focusables.length - 1];
        if (event.shiftKey) {
            if (document.activeElement === first || !panel.contains(document.activeElement)) {
                event.preventDefault();
                last.focus({ preventScroll: true });
            }
        } else if (document.activeElement === last || !panel.contains(document.activeElement)) {
            event.preventDefault();
            first.focus({ preventScroll: true });
        }
    });

    function updateLayoutControls() {
        const floating = panel.hasAttribute('data-agent-window');
        const left = document.body.classList.contains('oyiso-agent-dock-left');
        shell.update({
            canSplit: panel.hasAttribute('data-agent-split-available'),
            layout: floating ? 'floating' : left ? 'left' : 'right',
        });
    }

    const node = (tag, className, text) => {
        const element = document.createElement(tag);
        if (className) element.className = className;
        if (text !== undefined) element.textContent = text;
        return element;
    };

    async function api(path, options = {}) {
        const { live, ...init } = options;
        const streaming = live && window.oyisoAgentReadStream && window.TextDecoder && window.ReadableStream;
        const response = await fetch(config.url + path, {
            credentials: 'same-origin',
            ...init,
            cache: 'no-store',
            headers: { ...(options.body instanceof FormData ? {} : { 'Content-Type': 'application/json' }), ...(streaming ? { Accept: 'text/event-stream' } : {}), 'X-WP-Nonce': config.nonce, ...options.headers },
        });
        if (response.ok && streaming && response.headers?.get('Content-Type')?.includes('text/event-stream') && response.body?.getReader) return window.oyisoAgentReadStream(response, live);
        let data;
        try { data = await response.json(); } catch { throw new Error('服务器未返回有效数据，请检查网络或刷新页面。'); }
        if (!response.ok) {
            const error = new Error(data.message || `请求失败（HTTP ${response.status}）。`);
            error.status = response.status; error.code = data.code; error.data = data.data;
            throw error;
        }
        return data;
    }

    function liveReceiver(accepted) {
        let latest;
        const owner = {};
        return {
            event(type, data) {
                if (latest && liveOwners.get(latest.id) !== owner) return;
                if (type === 'text') {
                    if (!latest || data.id !== latest.id || typeof data.delta !== 'string') throw new Error('回复片段无效，请刷新对话。');
                    const previous = latest.step === data.step ? latest.partial?.text || '' : '';
                    latest = { ...latest, step: data.step, status: 'running', partial: { model: data.model, model_label: latest.partial?.model_label || latest.executions?.at(-1)?.model_label, text: previous + data.delta } };
                } else {
                    if (!Number.isSafeInteger(data.id) || !Array.isArray(data.conversation)) throw new Error('对话数据无效，请刷新重试。');
                    if (!latest) { accepted?.(data); liveOwners.set(data.id, owner); }
                    latest = data;
                }
                if (latest.id === runId && run?.status === 'cancelled' && latest.status !== 'cancelled') return;
                liveRuns.set(latest.id, latest);
                if (latest.id === runId && panelOpen) render(latest, true);
            },
            close() { if (latest && liveOwners.get(latest.id) === owner) { liveOwners.delete(latest.id); liveRuns.delete(latest.id); } },
            get received() { return !!latest; },
        };
    }

    function showConversationLoading() {
        if (!$('[data-agent-loading]', messages)) {
            pendingExecution = false;
            messageView.set([], 'loading', new Map(), undefined);
            conversationVersion = '';
            renderChanges([]);
            shell.sync({ progressParked: true });
        }
        messages.setAttribute('aria-busy', 'true');
    }

    function parkProgress() {
        pendingExecution = false;
        shell.sync({ progressParked: true });
    }

    function formatUsage(record) {
        const checks = [record.summary_calls ? `${record.summary_calls} 次整理` : '', record.review_calls ? `${record.review_calls} 次结果检查` : ''].filter(Boolean);
        const cached = Number(record.cached_tokens || 0);
        const input = Number(record.input_tokens || 0);
        const cacheText = cached > 0
            ? (input > 0 ? ` · 缓存命中 ${Math.min(100, Math.round((cached / input) * 100))}%` : ` · 缓存 ${cached.toLocaleString()}`)
            : '';
        return `${record.legacy ? '历史合并记录 · 最近任务 ' : ''}${Number(record.step || 0) + Number(record.summary_calls || 0) + Number(record.review_calls || 0)} 次模型调用${checks.length ? `（含 ${checks.join('、')}）` : ''} · ${record.legacy ? '累计 ' : ''}${Number(record.tokens || 0).toLocaleString()} Token${cacheText}${record.truncated ? ' · 记录较长，部分细节已省略' : ''}`;
    }

    function buildExecutions(next) {
        let records = (next.executions || []).filter(record => Number.isInteger(record.index) && (record.index === -1 || next.conversation[record.index]?.role === 'user'));
        if (!records.length) records = [{ index: next.conversation.map(entry => entry.role).lastIndexOf('user'), status: next.status, step: next.step, tokens: next.tokens, events: next.events, legacy: true }];
        const latest = records[records.length - 1];
        const map = new Map();
        for (const record of records) {
            const isLatest = record === latest;
            const status = isLatest ? next.status : (record.status === 'awaiting_input' ? 'completed' : record.status);
            const current = isLatest ? { ...record, status, step: next.step } : { ...record, status };
            map.set(current.index, {
                index: current.index,
                status: current.status,
                stateLabel: statuses[current.status] || current.status,
                usage: formatUsage(current),
                events: current.events || [],
            });
        }
        return { map, latestIndex: latest?.index };
    }

    function displayModel(model = '', label = '', selection = run?.selection) {
        if (label && label !== 'AI') return label;
        model ||= selection?.split('|').slice(1).join('|') || '';
        const matches = Object.entries(config.models || {}).filter(([id]) => id.endsWith(`|${model}`));
        return matches.length === 1 ? matches[0][1] : model || label || 'AI';
    }

    function showMessages(next, executionData, active, animate, partialLabel) {
        const models = [...new Set((next.events || []).filter(event => event.label === '模型已响应' && event.detail).map(event => event.detail))];
        const rows = next.conversation.map((entry, index) => ({
            key: 'message:' + index,
            index,
            role: entry.role,
            label: displayModel(entry.model || (models.length === 1 ? models[0] : ''), entry.model_label),
            text: entry.text,
            animate: animate && index === next.conversation.length - 1,
            attachments: entry.attachments,
            attachmentsKey: JSON.stringify(entry.attachments || []),
        }));
        if (next.partial?.text) rows.push({
            key: 'message:' + next.conversation.length,
            role: 'assistant',
            partial: true,
            streaming: active,
            label: partialLabel,
        });

        const current = executionData.latestIndex;
        for (const index of executionData.map.keys()) {
            const boundary = next.conversation.findIndex((entry, position) => position > index && entry.role === 'user');
            const end = boundary < 0 ? next.conversation.length : boundary;
            let lastReply = -1;
            for (let position = end - 1; position > index; position -= 1) {
                if (next.conversation[position].role === 'assistant') {
                    lastReply = position;
                    break;
                }
            }
            if (index === current && next.partial?.text) {
                rows[rows.length - 1].executionKey = index;
            } else if (index === current && active && lastReply >= 0) {
                const record = next.executions?.find(item => item.index === index);
                rows.push({
                    key: 'message:' + next.conversation.length,
                    role: 'assistant',
                    executionView: index,
                    executionKey: index,
                    label: displayModel('', record?.model_label, next.selection),
                });
            } else if (lastReply >= 0) {
                const target = rows.find(item => item.index === lastReply);
                if (target) target.executionKey = index;
            } else {
                const record = next.executions?.find(item => item.index === index);
                const row = {
                    key: index >= 0 && boundary < 0 && index === current ? 'message:' + next.conversation.length : 'execution:' + index,
                    role: 'assistant',
                    executionView: index,
                    executionKey: index,
                    label: displayModel('', record?.model_label, index === current ? next.selection : ''),
                };
                const position = rows.findIndex(item => item.index === boundary);
                if (position < 0) rows.push(row);
                else rows.splice(position, 0, row);
            }
        }
        const mode = !next.conversation.length && !next.partial?.text && !active ? 'empty' : 'messages';
        pendingExecution = false;
        messageView.set(rows, mode, executionData.map, current);
    }

    const connectionSnapshot = preset => JSON.stringify(Array.from(document.querySelectorAll(`[data-agent-connection="${preset}"]`), input => [input.name, input.type === 'checkbox' ? input.checked : input.value]));
    const connectionStates = new Map();
    document.querySelectorAll('[data-agent-test-connection]').forEach(button => {
        const preset = button.dataset.agentTestConnection;
        const state = { saved: connectionSnapshot(preset), revision: 0 };
        connectionStates.set(preset, state);
        button.disabled = !config.supported;
        const note = document.querySelector(`[data-agent-connection-notice="${preset}"]`);
        button.addEventListener('click', async () => {
            if (connectionSnapshot(preset) !== state.saved) {
                note.textContent = '请先保存模型配置，再测试连接。';
                return;
            }
            const revision = state.revision;
            const snapshot = state.saved;
            const controller = new AbortController();
            const timeout = setTimeout(() => controller.abort(), 45000);
            button.disabled = true;
            note.textContent = '正在检查模型连接与工具调用…';
            try {
                const result = await api(`connections/${preset}/test`, { method: 'POST', body: '{}', signal: controller.signal });
                note.textContent = revision === state.revision && snapshot === connectionSnapshot(preset) ? `${result.provider} / ${result.model}：${result.message}` : '配置已更新，请保存后重新测试连接。';
            } catch (error) {
                note.textContent = error.name === 'AbortError' ? '连接测试超时，请检查网络或稍后重试。' : error.message;
            } finally {
                clearTimeout(timeout);
                button.disabled = !config.supported;
            }
        });
    });
    document.addEventListener('input', event => {
        const preset = event.target.dataset.agentConnection;
        if (preset) document.querySelector(`[data-agent-connection-notice="${preset}"]`).textContent = '';
    });

    let noticeSeq = 0;
    function showNotice(text, error = false, retry = null, options = {}) {
        const pinned = scroll.scrollHeight - scroll.scrollTop - scroll.clientHeight < 90;
        const failed = run?.status === 'failed' && failedRequest(run) ? run : null;
        if (failed) {
            if (!text) { text = failed.error || '执行失败，原消息已保留。'; error = true; }
            retry ||= () => retryFailedMessage(failed);
        }
        const nextText = text || '';
        shell.sync({
            notice: {
                id: nextText ? ++noticeSeq : 0,
                text: nextText,
                error: !!error,
                retry: nextText ? retry : null,
                persistent: !!(nextText && options?.persistent),
            },
        });
        if (pinned) scroll.scrollTop = scroll.scrollHeight;
    }

    function failedRequest(next) {
        const index = next.conversation.map(entry => entry.role).lastIndexOf('user');
        return index < 0 ? null : { index, entry: next.conversation[index] };
    }

    function restoreFailedDraft(next) {
        const failed = failedRequest(next);
        if (!failed) return;
        const key = `${next.id}:${failed.index}`, saved = `${storageKey}:failed-draft:${next.id}`;
        if (recoveredFailures.has(key)) return;
        try { if (sessionStorage.getItem(saved) === String(failed.index)) return; } catch { /* Storage is optional. */ }
        recoveredFailures.add(key);
        if (!prompt.value && !(composer?.files() || []).length) {
            prompt.value = failed.entry.text; composer?.resize(); rememberDraft();
        }
        try { sessionStorage.setItem(saved, String(failed.index)); } catch { /* Storage is optional. */ }
    }

    async function retryFailedMessage(failed) {
        const request = failedRequest(failed);
        if (failed.id !== runId || run?.status !== 'failed' || !request || $('[data-agent-send]').disabled) return;
        const preserveDraft = prompt.value !== request.entry.text || (composer?.files() || []).length > 0;
        await send(request.entry.text, preserveDraft);
    }

    function remember(id) {
        try {
            if (id) localStorage.setItem(storageKey, String(id));
            else localStorage.removeItem(storageKey);
        } catch { /* Private browsing may disable localStorage. */ }
        history?.setCurrent();
    }

    function buildContext() {
        const selected = selectedModel;
        const model = config.contextModels?.[selected];
        const limit = Number.isSafeInteger(model?.limit) && model.limit > 0 ? model.limit : null;
        const usage = run?.context_usage?.selection === selected ? run.context_usage : null;
        const used = Number.isSafeInteger(usage?.input) && usage.input > 0 ? usage.input : null;
        const ratio = used !== null && limit !== null ? used / limit : null;
        const percent = ratio === null ? '-' : ratio > 0 && ratio < 0.001 ? '<0.1%' : `${Number((ratio * 100).toFixed(1))}%`;
        const count = used !== null ? `最近输入：${used.toLocaleString()} Token` : '最近输入：-';
        const capacity = limit !== null ? `模型容量：${limit.toLocaleString()} Token` : '模型容量：未知';
        const compacting = ['queued', 'running'].includes(run?.status) && run?.context_state?.phase === 'compacting';
        return {
            level: ratio === null ? 'unknown' : ratio >= 0.95 ? 'high' : ratio >= 0.8 ? 'warning' : 'normal',
            percent,
            offset: 100 - Math.min(1, Math.max(0, ratio || 0)) * 100,
            count,
            limit: capacity,
            compacting,
            label: `上下文用量${ratio === null ? '尚无法计算占比' : percent}。${count}。${capacity}。`,
        };
    }

    function renderContext() {
        shell.sync({ context: buildContext() });
    }

    function controls() {
        if (refillConfirmation && !currentRefill()) closeRefillConfirmation();
        const active = !!(run && ['queued', 'running'].includes(run.status));
        const ready = !!(config.enabled && config.supported);
        const stopping = cancelling.has(runId);
        const sendDisabled = !ready || !Object.hasOwn(config.models || {}, selectedModel) || loading || sending || deleting || changing.size > 0 || active || messageView.isEditing();
        const modelDisabled = !ready || loading || sending || deleting || changing.size > 0 || active;
        const promptDisabled = !ready || loading || sending || deleting;
        const stateLabel = sending ? '发送中' : loading ? '读取中' : pendingExecution ? '未发送' : run?.status === 'running' ? (run.partial?.text ? '回复中' : '思考中') : run ? statuses[run.status] || run.status : '尚未开始';
        const statusCode = pendingExecution ? (sending ? 'queued' : 'failed') : (run?.status || 'idle');
        const waiting = !loading && (sending || active);
        let responseText = sending ? '正在发送…' : run?.partial?.text ? '正在回复…' : '正在思考…';
        if (active && run.status === 'queued') responseText = run.step > 0 ? '正在继续处理…' : '正在准备回复…';
        if (active && run.context_state?.phase === 'compacting') responseText = '正在整理较早的对话…';
        if (active && run.completion_state === 'reviewing') responseText = '正在核对任务结果…';
        if (stopping) responseText = '正在停止…';
        const parked = !messageView.hasActiveExecution();
        composer?.setDisabled(promptDisabled);
        shell.sync({
            context: buildContext(),
            legacyProposalsHidden: !$('[data-agent-changes]').childElementCount,
            active,
            sending,
            stopping,
            sendDisabled,
            promptDisabled,
            modelDisabled,
            modelMenuOpen: !modelDisabled && shell.getSnapshot().modelMenuOpen,
            newDisabled: sending || deleting || changing.size > 0,
            refreshDisabled: !runId || loading || sending || changing.size > 0,
            refreshing,
            progressParked: parked,
            progressStatusLabel: stateLabel,
            progressStatusCode: statusCode,
            progressWaiting: waiting,
            progressResponseLabel: responseText,
        });
        messageView.setLiveStatus({
            waiting,
            responseLabel: responseText,
            stateLabel,
            statusCode,
        });
        messages.setAttribute('aria-busy', String(!!(sending || active || loading)));
        syncMessageActions();
    }

    function canReviseMessages() {
        return run && /^[a-f0-9]{64}$/.test(run.revision || '') && config.enabled && config.supported && Object.hasOwn(config.models || {}, selectedModel)
            && !loading && !sending && !deleting && !changing.size && !['queued', 'running'].includes(run.status);
    }

    function syncMessageActions() {
        const ready = canReviseMessages();
        messageView.setRevisionState(ready, sending);
        if (answerConfirmation && (answerConfirmation.id !== runId || answerConfirmation.revision !== run?.revision || !ready)) closeAnswerConfirmation();
    }

    function messageAction(index, action, trigger) {
        const entry = run?.conversation[index];
        if (!entry) return;
        if (action === 'copy') { copyMessage(entry.text, trigger); return; }
        if (!canReviseMessages() || messageView.isEditing()) return;
        const pending = { id: runId, index, revision: run.revision, role: entry.role, originalText: entry.text, trigger };
        if (action === 'edit') {
            messageView.openEditor(pending, entry.text);
            controls();
        } else if (dialogs) {
            answerConfirmation = pending;
            dialogs.openAnswer({
                onConfirm: () => {
                    const currentPending = answerConfirmation;
                    closeAnswerConfirmation();
                    if (currentPending) reviseMessage(currentPending, 'regenerate');
                },
                onClose: () => {
                    const trigger = answerConfirmation?.trigger;
                    answerConfirmation = null;
                    if (panelOpen) (trigger?.isConnected ? trigger : prompt).focus({ preventScroll: true });
                },
            });
        }
    }

    function paintMessage(element, text, role, animate) {
        if (role !== 'user' && window.oyisoAgentMarkdown) {
            window.oyisoAgentMarkdown(element, text, { animate, scroll });
        } else {
            element.replaceChildren();
            messageText(element, text || '');
        }
    }

    async function copyMessage(text, button) {
        let copied = false;
        try { if (navigator.clipboard?.writeText) { await navigator.clipboard.writeText(text); copied = true; } } catch { /* HTTP sites and denied clipboard access use the selection fallback. */ }
        if (!copied) {
            const focus = document.activeElement, selection = window.getSelection();
            const ranges = selection ? Array.from({ length: selection.rangeCount }, (_, index) => selection.getRangeAt(index).cloneRange()) : [];
            const field = node('textarea', 'oyiso-agent-copy-buffer'); field.value = text; field.readOnly = true;
            field.setAttribute('aria-label', '复制消息'); document.body.append(field); field.focus({ preventScroll: true }); field.select();
            try { copied = document.execCommand('copy'); } catch { /* Show a visible failure without claiming success. */ }
            finally {
                field.remove(); focus?.focus({ preventScroll: true });
                if (selection) { selection.removeAllRanges(); ranges.forEach(range => selection.addRange(range)); }
            }
        }
        if (!copied) { showNotice('复制失败，请选中消息后手动复制。', true); return; }
        if (!button.isConnected) return;
        button.setAttribute('aria-label', '已复制'); button.classList.add('is-copied');
        $('[role="status"]', button.parentElement).textContent = '已复制';
        setTimeout(() => { button.setAttribute('aria-label', '复制消息'); button.classList.remove('is-copied'); if (button.isConnected) $('[role="status"]', button.parentElement).textContent = ''; }, 2000);
    }

    function closeMessageEditor(focus = true) {
        const editor = messageView.closeEditor();
        if (!editor) return;
        if (focus && editor.trigger?.isConnected) editor.trigger.focus({ preventScroll: true });
        controls();
    }

    function closeAnswerConfirmation() {
        if (dialogs?.isOpen('answer')) dialogs.closeAnswer();
        else answerConfirmation = null;
    }

    async function reviseMessage(pending, action, text) {
        if (!canReviseMessages() || pending.id !== runId) return;
        if (pending.revision !== run.revision) { showNotice('对话已更新，请刷新后重试。', true); return; }
        const id = runId, sequence = ++sendSequence;
        let accepted = false;
        const accept = next => {
            if (accepted || id !== runId) return;
            accepted = true; closeMessageEditor(false); run = null; version = '';
            forgetModel(id); remember(id);
            sending = false; controls();
        };
        const receiver = liveReceiver(accept), controller = new AbortController();
        trackStream(id, controller);
        const timeout = setTimeout(() => controller.abort(), 180000);
        clearTimeout(timer); pollController?.abort(); ++pollRevision;
        sending = true; controls(); renderChanges(run.changes);
        try {
            const pageContext = window.oyisoAgentPage?.snapshot();
            const makeBody = revision => JSON.stringify({ action, revision, selection: selectedModel, ...(action === 'edit' ? { message: text } : {}), ...(pageContext ? { page_context: JSON.stringify(pageContext) } : {}) });
            const postRevision = revision => api(`runs/${id}/messages/${pending.index}`, { method: 'POST', body: makeBody(revision), signal: controller.signal, live: receiver.event });
            let next;
            try {
                next = await postRevision(pending.revision);
            } catch (firstError) {
                if (!accepted && firstError?.status === 409 && firstError?.code === 'agent_message_stale' && id === runId) {
                    const latest = await api(`runs/${id}`, { signal: controller.signal }).catch(() => null);
                    const sameTarget = latest && !['queued', 'running'].includes(latest.status)
                        && typeof latest.revision === 'string' && latest.revision !== pending.revision
                        && latest.conversation?.[pending.index]?.role === pending.role
                        && latest.conversation?.[pending.index]?.text === pending.originalText;
                    if (sameTarget && id === runId) {
                        run = latest;
                        next = await postRevision(latest.revision);
                    } else {
                        throw firstError;
                    }
                } else {
                    throw firstError;
                }
            }
            accept(next);
            if (id === runId && sequence === sendSequence && run?.status !== 'cancelled') render(next, true);
        } catch (error) {
            if (id === runId && (!accepted || run?.status !== 'cancelled')) showNotice(error.name === 'AbortError' ? '回复连接超时，请刷新查看对话进度。' : error.message, true);
        } finally {
            clearTimeout(timeout); untrackStream(id, controller); receiver.close();
            if (sequence === sendSequence) { sending = false; controls(); if (run) renderChanges(run.changes); }
            if (accepted) { loadLists(); if (id === runId && (!receiver.received || ['queued', 'running'].includes(run?.status))) poll(); }
        }
    }

    // Build links as DOM nodes; model output never becomes executable HTML.
    function messageText(element, text) {
        const pattern = /\[([^\]\n]+)\]\((https?:\/\/[^\s)]+)\)|(https?:\/\/[^\s<>]+)/g;
        let start = 0;
        for (const match of text.matchAll(pattern)) {
            element.append(document.createTextNode(text.slice(start, match.index)));
            const link = node('a', '', match[1] || match[3]);
            link.href = match[2] || match[3];
            link.target = '_blank';
            link.rel = 'noopener noreferrer';
            element.append(link);
            start = match.index + match[0].length;
        }
        element.append(document.createTextNode(text.slice(start)));
    }

    function contentText(html) {
        const template = document.createElement('template');
        template.innerHTML = html;
        template.content.querySelectorAll('script, style, noscript, iframe').forEach(element => element.remove());
        template.content.querySelectorAll('br').forEach(element => element.replaceWith(document.createTextNode('\n')));
        template.content.querySelectorAll('p, div, h1, h2, h3, h4, h5, h6, li, tr, blockquote').forEach(element => {
            if (element.tagName === 'LI') element.prepend(document.createTextNode('• '));
            element.append(document.createTextNode('\n'));
        });
        return template.content.textContent.replace(/\n{3,}/g, '\n\n').trim();
    }

    const mayWrite = name => Array.isArray(config.writeTools) && config.writeTools.includes(name);

    function currentEditor(postId, page = window.oyisoAgentPage?.snapshot()) {
        return postId > 0 && page?.post_id === postId && page.editor !== 'frontend';
    }

    function editorReview(postId, change, page) {
        const inEditor = currentEditor(postId, page);
        const expected = change.editor_before || change.before;
        const saved = change.saved || change.before;
        const fields = Object.keys(change.after).filter(key => change.after[key] !== change.before[key] || change.status === 'filled' && change.after[key] !== saved[key]);
        const baselines = change.status === 'filled'
            ? [expected, saved, change.after].map(snapshot => Object.fromEntries(fields.map(key => [key, snapshot[key]])))
            : [expected];
        const same = window.oyisoAgentPage?.sameField || ((_, a, b) => a === b);
        return { inEditor, changed: inEditor && !baselines.some(snapshot => Object.entries(snapshot).every(([key, value]) => same(key, page.fields[key], value))) };
    }

    const proposalStates = { confirmed: '已确认，等待执行', executing: '正在保存并核对', awaiting_save: '等待编辑器保存', verified: '已核对保存内容', needs_review: '待人工核对', blocked: '权限变更，未执行' };
    const proposalLabel = change => change.status !== 'reverted' && proposalStates[change.workflow?.phase];
    const canFillProposal = change => !change.workflow || ['pending', 'awaiting_save'].includes(change.workflow.phase);
    const awaitingEditorSave = data => data?.status !== 'cancelled' && [...(data?.changes || []), ...(data?.content_changes || [])].some(change => change.workflow?.phase === 'awaiting_save' && ['pending', 'filled'].includes(change.status));

    function renderChanges(changes) {
        const page = window.oyisoAgentPage?.snapshot();
        renderProposals({
            run,
            changes: changes || [],
            enabled: config.enabled,
            sending,
            changing,
            currentPostId: page?.post_id,
            mayWrite,
            editorReview: (postId, change) => editorReview(postId, change, page),
            canFillProposal,
            proposalLabel,
            contentText,
        });
        shell.sync({ legacyProposalsHidden: !$('[data-agent-changes]').childElementCount });
    }

    function confirmProductTrash(change, trigger) {
        if (!mayWrite('oyiso/apply-product-trash') || !dialogs || changing.has(change.id) || !run?.changes.some(item => item.id === change.id && item.type === 'trash' && item.status === 'pending') || ['queued', 'running', 'cancelled'].includes(run.status)) return;
        productConfirmation = { runId, proposal: change.id, trigger };
        dialogs.openProduct({
            description: '确定将“' + change.name + '”（#' + change.product_id + '，SKU：' + (change.sku || '未设置') + '）及其 ' + (change.variation_count || 0) + ' 个关联变体移入回收站？',
            onConfirm: () => {
                const pending = productConfirmation;
                if (!pending) return;
                closeProductConfirmation();
                if (pending.runId === runId && run?.changes.some(item => item.id === pending.proposal && item.type === 'trash' && item.status === 'pending')) applyChange(pending.proposal, 'trash');
            },
            onClose: () => {
                const opener = productConfirmation?.trigger;
                productConfirmation = null;
                if (opener?.isConnected) opener.focus();
                else if (panelOpen) prompt.focus();
            },
        });
    }

    function closeProductConfirmation() {
        if (dialogs?.isOpen('product')) dialogs.closeProduct();
        else productConfirmation = null;
    }

    function currentRefill() {
        const pending = refillConfirmation;
        if (!pending || pending.runId !== runId || !panelOpen || loading || sending || deleting || changing.size || !config.enabled || !config.supported || ['queued', 'running', 'cancelled'].includes(run?.status)) return;
        if (!mayWrite(`oyiso/apply-${pending.kind === 'product' ? 'product' : 'post'}-update`)) return;
        const change = (pending.kind === 'product' ? run?.changes : run?.content_changes)?.find(change => change.id === pending.proposal && change.status === 'filled' && canFillProposal(change));
        const postId = pending.kind === 'product' ? change?.product_id : change?.post_id;
        if (postId === pending.postId && currentEditor(postId)) return change;
    }

    function closeRefillConfirmation() {
        if (dialogs?.isOpen('refill')) dialogs.closeRefill();
        else refillConfirmation = null;
    }

    function requestEditorFill(change, kind, trigger) {
        const current = (kind === 'product' ? run?.changes : run?.content_changes)?.find(item => item.id === change.id);
        if (current?.status === 'pending') { fillEditor(current, kind); return; }
        if (current?.status !== 'filled' || !canFillProposal(current) || !dialogs) return;
        refillConfirmation = { runId, proposal: current.id, kind, postId: kind === 'product' ? current.product_id : current.post_id, trigger };
        if (!currentRefill()) { refillConfirmation = null; return; }
        dialogs.openRefill({
            description: `确认将“${current.title || current.name || '未命名'}”（#${refillConfirmation.postId}）的方案内容重新填入当前编辑器？`,
            onConfirm: () => {
                const resolved = currentRefill(), pending = refillConfirmation;
                closeRefillConfirmation();
                if (resolved && pending) fillEditor(resolved, pending.kind);
            },
            onClose: () => {
                const opener = refillConfirmation?.trigger;
                refillConfirmation = null;
                if (panelOpen && opener?.isConnected) opener.focus();
                else if (panelOpen) prompt.focus();
            },
        });
    }

    function render(next, animate = false) {
        if (next.id !== runId) return;
        const switching = !run || run.id !== next.id;
        const nearBottom = switching || (scroll.scrollHeight - scroll.scrollTop - scroll.clientHeight < 90);
        const active = ['queued', 'running'].includes(next.status);
        // Unsent choices belong to the conversation; active tasks use the server's model.
        if (active && (!run || !['queued', 'running'].includes(run.status))) forgetModel(next.id);
        if (!run || sending || active && selectedModel !== next.selection) {
            const selected = active ? next.selection : modelFor(next.id, next.selection);
            if (typeof selected === 'string') populateModels(config.models, selected);
        }
        run = next;
        cacheRun(next);
        if (next.status === 'cancelled') { liveRuns.delete(next.id); abortStreams(next.id); }
        if (next.status === 'failed') restoreFailedDraft(next);
        const executionData = buildExecutions(next);
        const signature = JSON.stringify([next.conversation, next.status, next.events, next.executions, next.changes, next.content_changes, next.mcp_actions, next.permission_requests, next.question_requests]);
        const partialLabel = next.partial?.text ? displayModel(next.partial.model, next.partial.model_label || next.executions?.at(-1)?.model_label) : '';
        const conversationSignature = JSON.stringify([next.conversation, [...executionData.map.keys()], partialLabel, active, !!next.partial?.text]);
        if (!version || pendingExecution || conversationSignature !== conversationVersion) {
            conversationVersion = conversationSignature;
            composer?.syncFiles(next.conversation.flatMap(entry => entry.attachments || []));
            showMessages(next, executionData, active, animate, partialLabel);
        } else if (signature !== version) {
            messageView.setExecutions(executionData.map, executionData.latestIndex);
        }
        controls();
        if (next.error || next.status === 'failed') showNotice(!next.selection && next.error.startsWith('尚无可用的工具调用模型') ? '此对话尚未选择模型。请在下方选择已添加的模型后重新发送。' : next.error || '执行失败，原消息已保留。', true, next.status === 'failed' && failedRequest(next) ? () => retryFailedMessage(next) : null);
        else if (next.status === 'cancelled') showNotice('任务已取消，后续步骤和待审核修改已停止。可继续发送新消息或新建对话。');
        else showNotice('');
        if (signature !== version) {
            version = signature;
            renderChanges(next.changes);
        }
        if (next.partial?.text) {
            const partialContent = $('.oyiso-agent-message-content', $('[data-agent-partial]', messages));
            if (window.oyisoAgentMarkdown) window.oyisoAgentMarkdown(partialContent, next.partial.text, { streaming: active, animate, scroll });
            else partialContent.textContent = next.partial.text;
        }
        syncMessageActions();
        if (nearBottom) scroll.scrollTop = scroll.scrollHeight;
    }

    function drive(id) {
        if (stepping.has(id) || liveRuns.has(id)) return;
        stepping.add(id);
        const receiver = liveReceiver();
        const revision = pollRevision;
        const controller = new AbortController();
        trackStream(id, controller);
        const timeout = setTimeout(() => controller.abort(), 180000);
        api(`runs/${id}/step`, { method: 'POST', body: '{}', signal: controller.signal, live: receiver.event })
            .then(data => { if (id === runId && revision === pollRevision && panelOpen && run?.status !== 'cancelled') render(data, true); })
            .catch(error => {
                if (id !== runId || revision !== pollRevision || !panelOpen || error.name === 'AbortError' || run?.status === 'cancelled') return;
                if (error.status === 404 && error.code === 'agent_task_missing') unavailableRun(id);
                else showNotice(error.message, true);
            })
            .finally(() => {
                clearTimeout(timeout); untrackStream(id, controller); receiver.close(); stepping.delete(id);
                if (id === runId && panelOpen && (['queued', 'running'].includes(run?.status) || awaitingEditorSave(run))) { clearTimeout(timer); timer = setTimeout(poll, 700); }
            });
    }

    function unavailableRun(id) {
        liveRuns.delete(id); liveOwners.delete(id); dropCachedRun(id);
        history?.forget(id);
        if (id !== runId) return;
        newConversation();
        showNotice('该对话已不存在或无法访问，已从记录中移除。');
    }

    async function poll(force = false) {
        clearTimeout(timer);
        const id = runId;
        if (!id || !panelOpen) return;
        if (!force && liveRuns.has(id)) { loading = false; render(liveRuns.get(id)); return; }
        const revision = ++pollRevision;
        pollController?.abort();
        const controller = new AbortController(); pollController = controller;
        const timeout = setTimeout(() => controller.abort(), 15000);
        loading = force || !run || run.id !== id;
        refreshing = force;
        if (!run || run.id !== id) showConversationLoading();
        controls();
        try {
            const data = await api(`runs/${id}`, { signal: controller.signal });
            if (id !== runId || revision !== pollRevision || !panelOpen) return;
            loading = false;
            refreshing = false;
            render(liveRuns.get(id) || data);
            if (data.status === 'queued' || data.recoverable || data.proposal_ready) drive(id);
            if (['queued', 'running'].includes(data.status)) timer = setTimeout(poll, 700);
            else if (awaitingEditorSave(data)) timer = setTimeout(poll, 2500);
        } catch (error) {
            if (id === runId && revision === pollRevision && panelOpen) {
                if (error.status === 404 && error.code === 'agent_task_missing') { unavailableRun(id); return; }
                loading = false;
                refreshing = false;
                controls();
                if (!run) { messageView.set([], 'error'); messages.setAttribute('aria-busy', 'false'); }
                showNotice(error.name === 'AbortError' ? '读取对话超时，请点击刷新重试。' : error.message, true);
                timer = setTimeout(poll, 6000);
            }
        } finally {
            clearTimeout(timeout);
            if (pollController === controller) pollController = undefined;
        }
    }

    async function send(override, preserveDraft = true) {
        const generated = typeof override === 'string';
        const keepDraft = generated && preserveDraft;
        const files = generated ? [] : composer?.files() || [];
        const message = generated ? override : prompt.value.trim() || (files.length ? '请分析附件。' : '');
        if (!message || $('[data-agent-send]').disabled) return;
        const source = runId, sequence = ++sendSequence;
        clearTimeout(timer); pollController?.abort(); ++pollRevision;
        const pendingIndex = run?.conversation?.length || 0;
        pendingExecution = true;
        messageView.submit(
            { key: 'message:' + pendingIndex, role: 'user', pending: true, text: message, fileNames: files.map(file => file.name).join('、') },
            { key: 'message:' + (pendingIndex + 1), role: 'assistant', executionView: 'pending', executionKey: 'pending', label: config.models?.[selectedModel] || 'AI' },
            { index: 'pending', status: 'queued', stateLabel: '发送中', usage: '', events: [], hideEmpty: true }
        );
        let accepted = false, sentId = 0;
        const controller = new AbortController();
        trackStream(source, controller);
        const accept = next => {
            if (accepted) return;
            accepted = true; sentId = next.id;
            if (sentId !== source) { untrackStream(source, controller); trackStream(sentId, controller); }
            sendingDraft = undefined;
            if (!keepDraft) forgetDraft(source);
            runId = next.id; run = null; version = '';
            if (!keepDraft) { composer?.switchTo(runId); prompt.value = ''; composer?.resize(); }
            remember(runId); rememberDraft();
            sending = false; controls(); scroll.scrollTop = scroll.scrollHeight;
        };
        const receiver = liveReceiver(accept);
        const timeout = setTimeout(() => controller.abort(), 180000);
        sending = true;
        if (!keepDraft) {
            sendingDraft = { id: source, text: prompt.value };
            rememberDraft(); prompt.value = ''; composer?.resize();
        }
        controls();
        scroll.scrollTop = scroll.scrollHeight;
        if (generated && run) renderChanges(run.changes);
        try {
            let body;
            const pageContext = window.oyisoAgentPage?.snapshot();
            if (files.length) {
                body = new FormData(); body.append('message', message); body.append('run_id', String(runId)); body.append('selection', selectedModel); files.forEach(file => body.append('files[]', file, file.name));
                if (pageContext) body.append('page_context', JSON.stringify(pageContext));
            } else body = JSON.stringify({ message, run_id: runId, selection: selectedModel, ...(pageContext ? { page_context: JSON.stringify(pageContext) } : {}) });
            const next = await api('runs', { method: 'POST', body, signal: controller.signal, live: receiver.event });
            if (!accepted) accept(next);
            if (sentId === runId && sequence === sendSequence && panelOpen && run?.status !== 'cancelled') render(next, true);
        } catch (error) { if ((!sentId || sentId === runId) && (!accepted || run?.status !== 'cancelled')) showNotice(error.name === 'AbortError' ? '回复连接超时，正在重新读取对话进度。' : error.message, true); }
        finally {
            clearTimeout(timeout); untrackStream(source, controller); untrackStream(sentId, controller); receiver.close();
            if (sequence === sendSequence) {
                const draft = sendingDraft; sendingDraft = undefined;
                if (!accepted && draft?.id === runId) { prompt.value ||= draft.text; composer?.resize(); rememberDraft(); }
                sending = false; controls(); if (generated && run) renderChanges(run.changes);
            }
            if (accepted && sentId === runId && (!receiver.received || ['queued', 'running'].includes(run?.status))) poll();
            if (accepted) loadLists();
        }
    }

    async function regenerate(change, kind = 'post') {
        const postId = kind === 'product' ? change.product_id : change.post_id;
        if (!['pending', 'filled'].includes(change.status) || !mayWrite(`oyiso/apply-${kind === 'product' ? 'product' : 'post'}-update`) || $('[data-agent-send]').disabled) return;
        if (!currentEditor(postId)) { showNotice('请在对应的内容编辑页重新生成方案。', true); return; }
        const affected = Object.entries(change.after).filter(([key, value]) => value !== change.before[key]).map(([key]) => views.proposalFieldLabels[key] || '内容').join('、');
        const target = kind === 'product' ? '商品' : change.post_type === 'page' ? '页面' : '文章';
        await send(`请按当前${target}（#${postId}）上一方案的修改要求，基于当前编辑器内容重新生成预览，涉及：${affected}。\n请在本轮先重新读取最新内容，保留我后续的编辑。只生成新预览，等待我确认，不要直接填入或保存。`);
    }

    async function applyChange(proposal, action, kind = 'changes') {
        if (changing.has(proposal)) return;
        const change = kind === 'changes' ? run?.changes.find(item => item.id === proposal) : null;
        const decision = { trash: 'apply', restore: 'revert' }[action] || action;
        const operation = change?.type === 'trash' || ['trash', 'restore'].includes(action) ? 'trash' : 'update';
        const permission = kind === 'mcp' ? run?.mcp_actions?.find(item => item.id === proposal)?.name : `oyiso/${decision}-product-${operation}`;
        if (action !== 'dismiss' && !mayWrite(permission)) return;
        const id = runId;
        if (action === 'apply' && change && operation === 'update' && currentEditor(change.product_id)) {
            try { window.oyisoAgentPage.check({ post_id: change.product_id, expected: change.editor_before || change.before }); } catch (error) { showNotice(error.message, true); return; }
        }
        changing.add(proposal);
        controls();
        renderChanges(run.changes);
        try {
            const next = await api(`runs/${id}/${kind}/${proposal}`, { method: 'POST', body: JSON.stringify({ action }) });
            if (id === runId) { version = ''; render(next); if (next.status === 'queued') poll(); }
            loadLists();
        } catch (error) { if (id === runId) { showNotice(error.message, true); if (change?.workflow && (!error.status || error.status === 409)) poll(); } }
        finally { changing.delete(proposal); controls(); if (runId === id && run) renderChanges(run.changes); }
    }

    async function decidePermission(proposal, action) {
        if (changing.has(proposal)) return;
        const id = runId;
        changing.add(proposal);
        controls();
        renderChanges(run.changes);
        try {
            const next = await api(`runs/${id}/permissions/${proposal}`, { method: 'POST', body: JSON.stringify({ action }) });
            if (Array.isArray(next.writeTools)) config.writeTools = next.writeTools;
            if (id === runId) { version = ''; render(next); if (next.status === 'queued') poll(); }
            loadLists();
        } catch (error) { if (id === runId) showNotice(error.message, true); }
        finally { changing.delete(proposal); controls(); if (runId === id && run) renderChanges(run.changes); }
    }

    async function answerQuestion(proposal, action, answers) {
        if (changing.has(proposal)) return;
        const id = runId;
        changing.add(proposal);
        controls();
        renderChanges(run.changes);
        try {
            const payload = action === 'submit' ? { action, answers } : { action };
            const next = await api(`runs/${id}/questions/${proposal}`, { method: 'POST', body: JSON.stringify(payload) });
            if (id === runId) { version = ''; render(next); if (next.status === 'queued') poll(); }
            loadLists();
        } catch (error) { if (id === runId) showNotice(error.message, true); }
        finally { changing.delete(proposal); controls(); if (runId === id && run) renderChanges(run.changes); }
    }

    async function fillEditor(change, kind = 'post') {
        if (changing.has(change.id)) return;
        const id = runId;
        changing.add(change.id); controls(); renderChanges(run.changes);
        try {
            if (!window.oyisoAgentPage) throw new Error('请在对应的内容编辑页使用此操作。');
            if (change.status === 'pending' && typeof window.oyisoAgentPage.check === 'function') {
                const preFields = {};
                const base = change.before && typeof change.before === 'object' ? change.before : {};
                for (const [key, value] of Object.entries(change.after && typeof change.after === 'object' ? change.after : {})) {
                    if (value !== base[key]) preFields[key] = value;
                }
                const prePayload = {
                    post_id: change.post_id || change.product_id,
                    expected: change.editor_before || base,
                    fields: preFields,
                };
                window.oyisoAgentPage.check(prePayload);
                if (typeof window.oyisoAgentPage.validateFields === 'function') {
                    window.oyisoAgentPage.validateFields(prePayload);
                }
            }
            const payload = await api(`runs/${id}/content/${change.id}`, { method: 'POST', body: JSON.stringify({ action: 'editor', kind }) });
            if (id !== runId) return;
            window.oyisoAgentPage.apply(payload);
            const next = await api(`runs/${id}/content/${change.id}`, { method: 'POST', body: JSON.stringify({ action: 'filled', kind, signature: payload.signature }) });
            if (id === runId) {
                version = ''; render(next); showNotice('内容已填入当前编辑器，尚未保存。请检查后使用 WordPress 的保存按钮。');
                if (change.workflow) { clearTimeout(timer); timer = setTimeout(poll, 2500); }
            }
            loadLists();
        } catch (error) { if (id === runId) { showNotice(error.message, true); if (change.workflow && (!error.status || error.status === 409)) poll(); } }
        finally { changing.delete(change.id); controls(); if (runId === id && run) renderChanges(run.changes); }
    }

    async function applyContent(change, action) {
        if (changing.has(change.id)) return;
        const id = runId;
        try {
            if (action === 'apply' && change.kind !== 'draft' && currentEditor(change.post_id)) window.oyisoAgentPage.check({ post_id: change.post_id, expected: change.before });
            changing.add(change.id); controls(); renderChanges(run.changes);
            const next = await api(`runs/${id}/content/${change.id}`, { method: 'POST', body: JSON.stringify({ action }) });
            if (id === runId) { version = ''; render(next); if (next.status === 'queued') poll(); }
            loadLists();
        } catch (error) { if (id === runId) { showNotice(error.message, true); if (change.workflow && (!error.status || error.status === 409)) poll(); } }
        finally { changing.delete(change.id); controls(); if (runId === id && run) renderChanges(run.changes); }
    }

    async function openRun(id) {
        if (panel.dataset.historyLayout !== 'sidebar') setHistory(false, false);
        if (sending || deleting || changing.size) {
            setPanel(true);
            showNotice('请等待当前操作完成后再切换对话。');
            return;
        }
        rememberDraft();
        if (id === runId && run) { if (!panelOpen) setPanel(true); return; }
        closeMessageEditor(false); closeAnswerConfirmation();
        clearTimeout(timer);
        const cached = liveRuns.get(id) || loadCachedRun(id);
        runId = id;
        run = null;
        version = '';
        conversationVersion = '';
        parkProgress();
        remember(id);
        prompt.value = draftFor(id);
        composer?.switchTo(id);
        rememberDraft();
        if (!cached) {
            showConversationLoading();
            $('[data-agent-changes]').replaceChildren();
            initialNotice();
        }
        setPanel(true);
    }

    function loadLists() { history?.reload(); }

    function openModelSettings(event) {
        const link = event.currentTarget;
        if (event.defaultPrevented || event.button !== 0 || event.ctrlKey || event.metaKey || event.shiftKey || event.altKey || (link.target && link.target !== '_self')) return;
        const target = new URL(link.href);
        const current = new URL(window.location.href);
        const samePage = target.origin === current.origin && target.pathname === current.pathname && target.searchParams.get('page') === current.searchParams.get('page');
        setPanel(false, false, false);
        if (!samePage) return;
        const handled = !document.dispatchEvent(new CustomEvent('oyiso-settings-navigate', { detail: link.dataset.agentTab, cancelable: true }));
        if (!handled) return;
        event.preventDefault();
        window.requestAnimationFrame(() => {
            const links = [...document.querySelectorAll('.oyiso-settings-nav [aria-current="page"]')];
            const activeLink = links.find(link => link.getClientRects().length) || links[0];
            activeLink?.focus({ preventScroll: true });
        });
        window.scrollTo({ top: 0, behavior: 'instant' });
    }
    toolbarTrigger?.setAttribute('aria-controls', panel.id);
    toolbarTrigger?.setAttribute('aria-expanded', 'false');
    toolbarTrigger?.addEventListener('click', event => {
        event.preventDefault();
        if (!config.enabled) return;
        openedFromToolbar = true;
        if (panelOpen) $('[data-agent-close]').focus({ preventScroll: true });
        else setPanel(true);
    });
    document.addEventListener('oyiso-launcher-preference-change', event => {
        if (config.enabled && typeof event.detail === 'boolean') setLauncherVisible(event.detail);
    });
    syncLauncherToggles();
    window.addEventListener('storage', event => {
        if (event.storageArea === localStorage && (event.key === storageKey + ':launcher' || event.key === null)) {
            setLauncherVisible(event.newValue !== '0', false);
        }
    });
    shell.connect({
        history() {
            shell.update({ settingsOpen: false });
            setHistory(panelHistory.hidden);
        },
        newConversation() {
            if (!shell.getSnapshot().newDisabled) newConversation();
        },
        refresh() {
            if (shell.getSnapshot().refreshDisabled) return;
            shell.update({ settingsOpen: false });
            rememberDraft();
            poll(true);
        },
        fullscreen() {
            shell.update({ settingsOpen: false });
            setFullscreen(!fullscreen);
        },
        close: () => setPanel(false),
        layout(choice) {
            if (choice !== 'floating' && !shell.getSnapshot().canSplit) return;
            if (choice !== 'floating') setSide(choice === 'left');
            setLayout(choice === 'floating');
        },
        reset() {
            setSide(false);
            panel.dispatchEvent(new Event('oyiso-agent-reset-geometry'));
        },
        modelSettings: openModelSettings,
        selectModel,
        setLauncherVisible,
        openLauncher() {
            if (!panelOpen && !launcherWrapper.hidden) setPanel(true);
        },
        hideLauncher: () => setLauncherVisible(false),
        send: () => send(),
        cancel: cancelCurrentRun,
    });
    historyDismiss.addEventListener('click', () => setHistory(false));
    sheetBackdrop?.addEventListener('click', event => {
        if (event.target !== sheetBackdrop || !panelOpen) return;
        setPanel(false);
    });
    sheetBackdrop?.addEventListener('wheel', event => {
        if (panelOpen) event.preventDefault();
    }, { passive: false });
    panel.addEventListener('oyiso-agent-sheet-dismiss', event => {
        if (!panelOpen) return;
        setPanel(false, true, true, event.detail || { fromDrag: true });
    });
    panel.addEventListener('oyiso-agent-history-layout', syncHistory);
    panel.addEventListener('oyiso-agent-geometry-start', () => {
        if (cancelPanelMotion) finishPanelMotion();
        if (cancelFullscreenMotion) finishFullscreenMotion(false);
        shell.update({ settingsOpen: false, launcherMenuOpen: false, modelMenuOpen: false });
    });
    const closeTransientMenus = () => shell.update({ settingsOpen: false, launcherMenuOpen: false, modelMenuOpen: false });
    window.addEventListener('resize', closeTransientMenus);
    panel.addEventListener('oyiso-agent-layout-sync', closeTransientMenus);
    document.addEventListener('keydown', event => {
        const { settingsOpen, launcherMenuOpen, modelMenuOpen } = shell.getSnapshot();
        if (event.defaultPrevented || settingsOpen || launcherMenuOpen || modelMenuOpen || dialogs?.anyOpen()) return;
        if (event.key === 'Escape' && panelOpen && (fullscreen || panel.hasAttribute('data-agent-sheet') || panel.contains(event.target) || event.target === document.body || event.target === launcher)) {
            event.preventDefault();
            if (messageView.isEditing()) {
                if (!sending) closeMessageEditor();
                return;
            }
            if (!panelHistory.hidden && (!fullscreen || panel.dataset.historyLayout !== 'sidebar')) setHistory(false);
            else if (fullscreen && !panel.hasAttribute('data-agent-sheet')) setFullscreen(false);
            else setPanel(false);
        }
    });
    prompt.addEventListener('compositionstart', () => { composing = true; });
    prompt.addEventListener('compositionend', () => { composing = false; });
    prompt.addEventListener('keydown', event => {
        if (event.key !== 'Enter' || event.isComposing || composing || event.keyCode === 229) return;
        if (event.ctrlKey || event.metaKey || event.altKey) {
            event.preventDefault();
            if (prompt.disabled || prompt.readOnly || prompt.value.length - (prompt.selectionEnd - prompt.selectionStart) >= prompt.maxLength) return;
            prompt.setRangeText('\n', prompt.selectionStart, prompt.selectionEnd, 'end');
            prompt.dispatchEvent(new Event('input', { bubbles: true }));
        } else if (!event.shiftKey) {
            event.preventDefault();
            send();
        }
    });
    prompt.addEventListener('change', event => event.stopPropagation());
    prompt.addEventListener('keypress', event => event.stopPropagation());
    prompt.addEventListener('input', rememberDraft);
    document.addEventListener('oyiso-agent-models-updated', event => { populateModels(event.detail); controls(); initialNotice(); });
    document.addEventListener('oyiso-agent-context-models-updated', event => { config.contextModels = event.detail || {}; renderContext(); });
    document.addEventListener('oyiso-agent-files-deleted', event => {
        if (!Array.isArray(event.detail)) return;
        hydrateRunCache();
        let cacheChanged = false;
        for (const cached of runCache.values()) {
            for (const entry of cached.conversation || []) {
                for (const file of entry.attachments || []) {
                    if (event.detail.includes(file.id) && !file.deleted) {
                        file.deleted = true;
                        cacheChanged = true;
                    }
                }
            }
        }
        if (cacheChanged) persistRunCache();
        if (!run) return;
        for (const entry of run.conversation) for (const file of entry.attachments || []) if (event.detail.includes(file.id)) file.deleted = true;
        render(run);
    });
    document.addEventListener('visibilitychange', () => {
        if (document.hidden || !panelOpen) return;
        api('status').then(state => {
            const prevReady = !!(config.supported && config.enabled && Object.keys(config.models || {}).length);
            if (typeof state.enabled === 'boolean') config.enabled = state.enabled;
            if (typeof state.supported === 'boolean') config.supported = state.supported;
            if (Array.isArray(state.writeTools)) config.writeTools = state.writeTools;
            syncLauncherToggles();
            if (toolbarItem) toolbarItem.hidden = !config.enabled;
            if (!mayWrite('oyiso/apply-product-trash') && productConfirmation) closeProductConfirmation();
            if (state.models) populateModels(state.models);
            if (!config.enabled) setPanel(false, false, false);
            if (run) renderChanges(run.changes);
            controls();
            const nextReady = !!(config.supported && config.enabled && Object.keys(config.models || {}).length);
            if (!nextReady || prevReady !== nextReady) initialNotice();
        }).catch(() => {});
    });
    function newConversation(options = {}) {
        closeMessageEditor(false); closeAnswerConfirmation();
        if (!options.discardCurrent) rememberDraft();
        const draft = runId === 0 ? '' : draftFor(0);
        if (runId === 0) forgetDraft(0);
        if (panel.dataset.historyLayout !== 'sidebar') setHistory(false, false);
        clearTimeout(timer); pollController?.abort(); pollRevision++; loading = false; refreshing = false; runId = 0; run = null; version = ''; remember(0);
        parkProgress();
        let preferred;
        try { preferred = localStorage.getItem(storageKey + ':model'); } catch { /* Storage is optional. */ }
        populateModels(config.models, Object.hasOwn(config.models || {}, preferred) ? preferred : '');
        messageView.set([], 'empty', new Map(), undefined);
        conversationVersion = '';
        messages.setAttribute('aria-busy', 'false');
        renderChanges([]);
        prompt.value = draft;
        composer?.switchTo(0);
        rememberDraft();
        controls(); initialNotice(); prompt.focus();
    }

    async function cancelCurrentRun() {
        if (cancelling.has(runId) || !run || !['queued', 'running'].includes(run.status)) return;
        const id = runId;
        cancelling.add(id); controls();
        try { const data = await api(`runs/${id}/cancel`, { method: 'POST', body: '{}' }); abortStreams(id); if (id === runId) render(data); loadLists(); }
        catch (error) {
            if (error.status === 404 && error.code === 'agent_task_missing') unavailableRun(id);
            else { if (id === runId) showNotice(error.message, true); loadLists(); }
        }
        finally { cancelling.delete(id); controls(); }
    }
    composer = window.oyisoAgentComposer({ panel, prompt, key: storageKey, api, notice: showNotice });
    history = window.oyisoAgentHistory({
        api, openRun, current: () => runId, unavailable: unavailableRun,
        closePanelHistory: () => setHistory(false),
        updated: data => {
            if (data.status === 'cancelled') {
                liveRuns.delete(data.id);
                abortStreams(data.id);
            }
            cacheRun(data);
            if (data.id === runId) render(data);
        },
        canDelete: () => !sending && !changing.size,
        deleting: value => { deleting = value; controls(); },
        removed: ids => {
            ids.forEach(id => { forgetDraft(id); dropCachedRun(id); });
            if (ids.includes(runId)) newConversation({ discardCurrent: true });
        },
    });

    function initialNotice() {
        if (!config.supported) showNotice('AI Agent 需要 WordPress 7.0 或以上版本。', true, null, { persistent: true });
        else if (!config.enabled) showNotice('请先在「模型配置」中启用 AI Agent，并配置模型连接。', false, null, { persistent: true });
        else if (!Object.keys(config.models || {}).length) showNotice('暂无可用模型，请先在「模型配置」中保存提供商密钥并添加模型。', false, null, { persistent: true });
        else showNotice('');
    }
    document.addEventListener('oyiso-settings-saved', event => {
        const errors = event.detail?.errors || {};
        api('status').then(state => {
            config.enabled = state.enabled;
            config.supported = state.supported;
            syncLauncherToggles();
            if (toolbarItem) toolbarItem.hidden = !config.enabled;
            config.writeTools = Array.isArray(state.writeTools) ? state.writeTools : [];
            if (!mayWrite('oyiso/apply-product-trash') && productConfirmation) closeProductConfirmation();
            if (run) renderChanges(run.changes);
            if (state.models) populateModels(state.models);
            if (!config.enabled) setPanel(false, false, false);
            for (const [name, configured] of Object.entries(state.secrets || {})) {
                if (errors[`agent_${name}`]) continue;
                const input = document.querySelector(`input[name="oyiso[agent_${name}]"]`);
                const clear = document.querySelector(`input[type="checkbox"][name="oyiso[agent_${name}_clear]"]`);
                if (input) { input.value = ''; input.placeholder = configured ? '已配置，留空保持' : '尚未配置'; }
                if (clear) clear.checked = false;
            }
            for (const [preset, connection] of connectionStates) {
                connection.revision++;
                if (!Object.keys(errors).some(name => name.startsWith(`agent_${preset}_`))) connection.saved = connectionSnapshot(preset);
                document.querySelector(`[data-agent-connection-notice="${preset}"]`).textContent = '';
            }
            controls(); initialNotice();
        }).catch(error => showNotice(error.message, true));
    });
    let preferredModel;
    try { preferredModel = localStorage.getItem(storageKey + ':model'); } catch { /* Storage is optional. */ }
    messageView.set([], 'empty');
    populateModels(config.models, Object.hasOwn(config.models || {}, preferredModel) ? preferredModel : '');
    controls(); initialNotice(); loadLists();
    let savedSide = null;
    let savedLayout = null;
    try {
        const saved = Number(localStorage.getItem(storageKey));
        if (Number.isSafeInteger(saved) && saved > 0) runId = saved;
        prompt.value = draftFor(runId);
        composer.switchTo(runId);
        savedSide = localStorage.getItem(storageKey + ':side');
        savedLayout = localStorage.getItem(storageKey + ':layout');
    } catch { /* Storage is optional. */ }
    setSide(savedSide === 'left');
    setLayout(savedLayout !== 'docked');
    try {
        if (localStorage.getItem(storageKey + ':fullscreen') === '1') setFullscreen(true, false);
        if (localStorage.getItem(storageKey + ':history-open') === '1') setHistory(true, false, false);
        if (localStorage.getItem(storageKey + ':open') === '1') setPanel(true, false, false);
    } catch { /* Storage is optional. */ }
    syncHistory();
    // Keep the launcher unpainted until its saved geometry and open state are restored.
    launcher.getBoundingClientRect();
    launcherWrapper.removeAttribute('data-agent-initializing');
    launcherWrapper.style.removeProperty('visibility');
})();
