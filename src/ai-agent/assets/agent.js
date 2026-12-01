(() => {
    'use strict';

    const config = window.oyisoAgent;
    const panel = document.getElementById('oyiso-agent-panel');
    const launcher = document.getElementById('oyiso-agent-launcher');
    const launcherWrapper = document.getElementById('oyiso-agent-launcher-wrap');
    const launcherMenu = document.getElementById('oyiso-agent-launcher-menu');
    const toolbarItem = document.getElementById('wp-admin-bar-oyiso-agent');
    const toolbarTrigger = toolbarItem?.querySelector('a');
    const toolbarMenu = document.querySelector('#wp-admin-bar-oyiso > a');
    const chat = document.getElementById('oyiso-agent-chat');
    if (!config || !panel || !launcher || !launcherWrapper || !chat) return;

    const $ = (selector, root = panel) => root?.querySelector(selector);
    const prompt = $('#oyiso-agent-prompt');
    const modelSelect = $('[data-agent-model]');
    const contextMeter = $('[data-agent-context]');
    const messages = $('[data-agent-messages]');
    const scroll = $('.oyiso-agent-scroll');
    const empty = messages.firstElementChild.cloneNode(true);
    const notice = $('[data-agent-notice]');
    const responseStatus = $('[data-agent-response-status]');
    const responseLabel = $('[data-agent-response-label]');
    const progress = $('.oyiso-agent-progress');
    const progressParking = $('[data-agent-progress-parking]');
    const progressState = $('[data-agent-status]', progress);
    const progressUsage = $('[data-agent-usage]', progress);
    const progressEvents = $('[data-agent-events]', progress);
    const progressRecords = new Map();
    const progressVersions = new WeakMap();
    progressParking.append(responseStatus);
    const panelHistory = $('#oyiso-agent-panel-history');
    const historyToggle = $('[data-agent-history-toggle]');
    const historyDismiss = $('[data-agent-history-dismiss]');
    const layoutMenu = $('[data-agent-layout-menu]');
    const settingsMenu = $('[data-agent-settings-menu]');
    const settingsToggle = $('[data-agent-settings-toggle]');
    const launcherToggles = document.querySelectorAll('[data-agent-launcher-toggle]');
    const launcherPreference = document.querySelector('[data-agent-launcher-preference]');
    const launcherSwitcher = launcherPreference?.closest('.csf--switcher');
    const launcherActions = Array.from(launcherMenu.querySelectorAll('button'));
    const productDialog = document.querySelector('[data-agent-product-dialog]');
    let productConfirmation;
    const refillDialog = document.querySelector('[data-agent-refill-dialog]');
    let refillConfirmation;
    const answerDialog = document.querySelector('[data-agent-answer-dialog]');
    let answerConfirmation;
    let messageEditor;
    const statuses = { queued: '等待执行', running: '执行中', waiting: '等待确认', awaiting_input: '等待补充', blocked: '无法继续', completed: '已完成', failed: '执行失败', cancelled: '已取消' };
    const fields = { description: '长描述', short_description: '短描述', seo_title: 'SEO 标题', seo_description: 'SEO 描述', seo_keywords: '目标关键词' };
    const storageKey = `oyiso-agent:${config.user}:${new URL(config.url).pathname}`;
    const changing = new Set();
    let history;
    let composer;
    let deleting = false;
    let refreshing = false;
    const liveRuns = new Map();
    const liveOwners = new Map();
    let sendSequence = 0;
    const drafts = new Map();
    const modelDrafts = new Map();
    const recoveredFailures = new Set();
    const messageEntries = new WeakMap();
    let run = null;
    let runId = 0;
    let timer;
    let sending = false;
    let sendingDraft;
    const cancelling = new Set();
    let composing = false;
    const stepping = new Set();
    let loading = false;
    let pollRevision = 0;
    let pollController;
    let version = '';
    let conversationVersion = '';
    let panelOpen = false;
    let openedFromToolbar = false;
    let cancelPanelMotion;
    let fullscreen = false;
    let fullscreenPreviousFloating = false;

    function store(key, value) {
        try { localStorage.setItem(storageKey + key, value); } catch { /* Storage is optional. */ }
    }

    function alignContent() {
        const width = `${Math.max(0, scroll.offsetWidth - scroll.clientWidth)}px`;
        if (panel.style.getPropertyValue('--oyiso-agent-scrollbar') !== width) panel.style.setProperty('--oyiso-agent-scrollbar', width);
    }
    window.addEventListener('resize', alignContent);
    window.addEventListener('resize', updateLayoutControls);
    if (window.ResizeObserver) new ResizeObserver(alignContent).observe(scroll);

    function populateModels(choices = config.models || {}, selected = modelSelect.value) {
        config.models = Object.fromEntries(Object.entries(choices).filter(([id, name]) => id.includes('|') && typeof name === 'string'));
        modelSelect.replaceChildren();
        const groups = new Map();
        for (const [id, name] of Object.entries(config.models)) {
            const separator = id.indexOf('|');
            const connection = id.slice(0, separator), model = id.slice(separator + 1);
            let group = groups.get(connection);
            if (!group) {
                group = document.createElement('optgroup');
                const suffix = ' / ' + model;
                group.label = name.endsWith(suffix) ? name.slice(0, -suffix.length) : name;
                groups.set(connection, group);
                modelSelect.append(group);
            }
            group.append(new Option(model, id));
        }
        if (selected && !Object.hasOwn(config.models, selected)) {
            const missing = new Option('原模型已不可用，请重新选择', selected); missing.disabled = true; modelSelect.add(missing);
        }
        if (!modelSelect.options.length) modelSelect.add(new Option('暂无可用模型，请先添加', ''));
        if (selected) modelSelect.value = selected;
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

    function setHistory(open, focus = true) {
        panelHistory.hidden = !open;
        historyToggle.setAttribute('aria-expanded', String(open));
        store(':history-open', open ? '1' : '0');
        syncHistory();
        if (open) history?.reloadPanel();
        if (focus) (open ? $('[data-agent-history-back]') : settingsToggle).focus({ preventScroll: true });
    }

    function syncHistory() {
        const overlay = !panelHistory.hidden && panel.dataset.historyLayout !== 'sidebar';
        const moveFocus = overlay && chat.contains(document.activeElement);
        chat.toggleAttribute('inert', overlay);
        historyDismiss.hidden = !overlay;
        if (moveFocus) $('[data-agent-history-back]').focus({ preventScroll: true });
    }

    function finishPanelMotion() {
        cancelPanelMotion?.();
        cancelPanelMotion = undefined;
        document.body.classList.remove('oyiso-agent-transitioning');
        panel.hidden = !panelOpen;
        window.dispatchEvent(new Event('resize'));
    }

    function setPanel(open, focus = true, animate = true) {
        if (open && !config.enabled) return;
        closeLauncherMenu();
        const wasOpen = panelOpen;
        const moving = animate && open !== panelOpen && !window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
        cancelPanelMotion?.();
        cancelPanelMotion = undefined;
        if (moving) {
            panel.hidden = false;
            launcherWrapper.hidden = !config.enabled || !config.showLauncher;
            document.body.classList.add('oyiso-agent-transitioning');
            // Commit the starting position before changing the transition target.
            panel.getBoundingClientRect();
            launcherWrapper.getBoundingClientRect();
        }
        panelOpen = open;
        panel.toggleAttribute('inert', !open);
        panel.setAttribute('aria-hidden', String(!open));
        launcher.setAttribute('aria-expanded', String(open));
        toolbarTrigger?.setAttribute('aria-expanded', String(open));
        document.body.classList.toggle('oyiso-agent-open', open);
        store(':open', open ? '1' : '0');
        if (moving) {
            const ended = event => { if (event.target === panel && event.propertyName === 'transform') finishPanelMotion(); };
            panel.addEventListener('transitionend', ended);
            // Hidden tabs or interrupted transitions may not dispatch transitionend.
            const timeout = setTimeout(finishPanelMotion, 250);
            cancelPanelMotion = () => { clearTimeout(timeout); panel.removeEventListener('transitionend', ended); };
            window.dispatchEvent(new Event('resize'));
        } else {
            finishPanelMotion();
        }
        if (open) {
            alignContent();
            if (focus) $('[data-agent-close]').focus({ preventScroll: true });
            poll();
            if (!wasOpen && !panelHistory.hidden) history?.reloadPanel();
        } else {
            setSettingsMenu(false, false);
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
        for (const toggle of launcherToggles) {
            toggle.setAttribute('aria-checked', String(config.showLauncher));
            toggle.disabled = !config.enabled;
        }
        if (launcherSwitcher) {
            launcherPreference.value = config.showLauncher ? '1' : '0';
            launcherSwitcher.classList.toggle('csf--active', config.showLauncher);
            launcherSwitcher.setAttribute('aria-checked', String(config.showLauncher));
            launcherSwitcher.setAttribute('aria-disabled', String(!config.enabled));
            launcherSwitcher.tabIndex = config.enabled ? 0 : -1;
        }
    }

    function setLauncherVisible(visible, persist = true) {
        closeLauncherMenu();
        config.showLauncher = visible;
        syncLauncherToggles();
        if (persist) store(':launcher', visible ? '1' : '0');
        panel.dispatchEvent(new Event('oyiso-agent-launcher-visibility'));
    }

    function openLauncherMenu(x, y) {
        launcherMenu.hidden = false;
        launcherMenu.removeAttribute('inert');
        const width = document.documentElement.clientWidth || window.innerWidth;
        launcherMenu.style.left = `${Math.max(8, Math.min(x, width - launcherMenu.offsetWidth - 8))}px`;
        launcherMenu.style.top = `${Math.max(8, Math.min(y, window.innerHeight - launcherMenu.offsetHeight - 8))}px`;
        launcherActions[0]?.focus({ preventScroll: true });
    }

    function closeLauncherMenu(focus = false) {
        if (launcherMenu.hidden) return;
        launcherMenu.hidden = true;
        launcherMenu.setAttribute('inert', '');
        if (focus) launcher.focus({ preventScroll: true });
    }

    function setLayout(floating) {
        if (fullscreen) setFullscreen(false);
        if (cancelPanelMotion) finishPanelMotion();
        document.body.classList.toggle('oyiso-agent-floating', floating);
        store(':layout', floating ? 'floating' : 'docked');
        updateLayoutControls();
        window.dispatchEvent(new Event('resize'));
    }

    function setSide(left) {
        if (fullscreen) setFullscreen(false);
        if (cancelPanelMotion) finishPanelMotion();
        document.body.classList.toggle('oyiso-agent-dock-left', left);
        store(':side', left ? 'left' : 'right');
        updateLayoutControls();
        window.dispatchEvent(new Event('resize'));
    }

    function setFullscreen(open) {
        if (open === fullscreen || (open && !config.enabled)) return;
        if (cancelPanelMotion) finishPanelMotion();
        if (open) fullscreenPreviousFloating = document.body.classList.contains('oyiso-agent-floating');
        fullscreen = open;
        document.body.classList.toggle('oyiso-agent-floating', open || fullscreenPreviousFloating);
        panel.toggleAttribute('data-agent-fullscreen', open);
        const button = $('[data-agent-fullscreen-toggle]');
        button.setAttribute('aria-pressed', String(open));
        button.title = open ? '退出全屏' : '全屏';
        button.setAttribute('aria-label', button.title);
        $('[data-agent-fullscreen-icon="enter"]').hidden = open;
        $('[data-agent-fullscreen-icon="exit"]').hidden = !open;
        store(':fullscreen', open ? '1' : '0');
        updateLayoutControls();
        window.dispatchEvent(new Event('resize'));
    }

    function updateLayoutControls() {
        const floating = panel.hasAttribute('data-agent-window');
        const available = panel.hasAttribute('data-agent-split-available');
        const left = document.body.classList.contains('oyiso-agent-dock-left');
        layoutMenu.querySelectorAll('[data-agent-layout-choice]').forEach(button => {
            const choice = button.dataset.agentLayoutChoice;
            button.disabled = choice !== 'floating' && !available;
            if (choice !== 'floating') button.title = available ? choice === 'left' ? '左侧分屏' : '右侧分屏' : '窗口较窄，请放大浏览器窗口后使用分屏';
            button.setAttribute('aria-checked', String(choice === (floating ? 'floating' : left ? 'left' : 'right')));
        });
    }

    function setSettingsMenu(open, focus = true) {
        settingsMenu.hidden = !open;
        settingsMenu.toggleAttribute('inert', !open);
        settingsToggle.setAttribute('aria-expanded', String(open));
        if (open) {
            panel.setAttribute('data-agent-menu-open', '');
            placeSettingsMenu();
        } else {
            // Keep the closing menu visible beyond the panel edge until its fade finishes.
            const displayTransition = () => settingsMenu.getAnimations?.().find(animation => animation.transitionProperty === 'display' && animation.playState !== 'finished');
            const finish = () => {
                if (settingsMenu.hidden && !displayTransition()) panel.removeAttribute('data-agent-menu-open');
            };
            const animation = displayTransition();
            if (animation) animation.finished.then(finish, finish);
            else finish();
        }
        if (focus) (open ? menuItems()[0] : settingsToggle)?.focus({ preventScroll: true });
    }

    function placeSettingsMenu() {
        const trigger = settingsToggle.getBoundingClientRect();
        const below = window.innerHeight - trigger.bottom - 12;
        const above = trigger.top - 12;
        // The header can sit at the bottom while the body is outside the viewport.
        const up = below < Math.min(settingsMenu.scrollHeight, 240) && above > below;
        settingsMenu.toggleAttribute('data-agent-menu-up', up);
        settingsMenu.style.top = up ? 'auto' : 'calc(100% + 8px)';
        settingsMenu.style.bottom = up ? 'calc(100% + 8px)' : 'auto';
        settingsMenu.style.maxHeight = `${Math.max(32, up ? above : below)}px`;
        const left = trigger.right - settingsMenu.offsetWidth;
        const desired = Math.max(5, Math.min(left, (document.documentElement.clientWidth || window.innerWidth) - settingsMenu.offsetWidth - 5));
        settingsMenu.style.transform = `translateX(${desired - left}px)`;
    }

    const menuItems = () => Array.from(settingsMenu.querySelectorAll('button, a')).filter(button => !button.disabled && !button.closest('[hidden]') && getComputedStyle(button).display !== 'none');

    const node = (tag, className, text) => {
        const element = document.createElement(tag);
        if (className) element.className = className;
        if (text !== undefined) element.textContent = text;
        return element;
    };

    function createIcon(name) {
        const namespace = 'http://www.w3.org/2000/svg';
        const icon = document.createElementNS(namespace, 'svg');
        const attributes = {
            viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor', 'stroke-width': '2',
            'stroke-linecap': 'round', 'stroke-linejoin': 'round', 'aria-hidden': 'true', focusable: 'false',
        };
        for (const [attribute, value] of Object.entries(attributes)) icon.setAttribute(attribute, value);
        const use = document.createElementNS(namespace, 'use');
        use.setAttribute('href', `#oyiso-agent-lucide-${name}`);
        icon.append(use);
        return icon;
    }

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
            error.status = response.status; error.code = data.code;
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
            const state = node('div', 'oyiso-agent-loading'); state.dataset.agentLoading = ''; state.setAttribute('role', 'status');
            const spinner = node('span', 'oyiso-agent-loading-spinner'); spinner.setAttribute('aria-hidden', 'true');
            state.append(spinner, node('span', '', '正在加载对话…')); messages.replaceChildren(state);
        }
        messages.setAttribute('aria-busy', 'true');
    }

    function copyProgress() {
        const copy = progress.cloneNode(true);
        $('[data-agent-response-status]', copy)?.remove();
        for (const name of ['status', 'usage', 'events']) $(`[data-agent-${name}]`, copy)?.removeAttribute(`data-agent-${name}`);
        $('.oyiso-agent-progress-title', copy).hidden = false;
        $('.oyiso-agent-progress-state', copy).hidden = false;
        return copy;
    }

    function freezeProgress() {
        const index = Number(progress.dataset.executionIndex);
        if (progressRecords.get(index) !== progress) return;
        const copy = copyProgress(); progressRecords.set(index, copy); progress.replaceWith(copy);
    }

    function parkProgress() {
        progressParking.append(progress, responseStatus); progress.hidden = true; progress.open = false;
        delete progress.dataset.executionIndex; progressRecords.clear();
    }

    function fillProgress(element, record) {
        element.hidden = false; element.dataset.executionIndex = String(record.index); element.dataset.status = record.status;
        const state = $('.oyiso-agent-progress-state', element); state.hidden = false; state.textContent = statuses[record.status] || record.status;
        const checks = [record.summary_calls ? `${record.summary_calls} 次整理` : '', record.review_calls ? `${record.review_calls} 次结果检查` : ''].filter(Boolean);
        $('.oyiso-agent-progress-usage', element).textContent = `${record.legacy ? '历史合并记录 · 最近任务 ' : ''}${Number(record.step || 0) + Number(record.summary_calls || 0) + Number(record.review_calls || 0)} 次模型调用${checks.length ? `（含 ${checks.join('、')}）` : ''} · ${record.legacy ? '累计 ' : ''}${Number(record.tokens || 0).toLocaleString()} Token${record.truncated ? ' · 记录较长，部分细节已省略' : ''}`;
        const signature = JSON.stringify(record.events || []);
        if (progressVersions.get(element) === signature) return;
        progressVersions.set(element, signature);
        const list = $('.oyiso-agent-progress-events', element); list.replaceChildren();
        for (const event of record.events || []) {
            const item = node('li', `is-${event.type}`); item.append(node('span', '', event.label));
            if (event.detail) { const detail = node('small'); messageText(detail, event.detail); item.append(detail); }
            list.append(item);
        }
        if (!list.childElementCount) list.append(node('li', 'description', ['queued', 'running'].includes(record.status) ? '等待模型响应…' : '本轮没有额外执行事件。'));
    }

    function renderExecutions(next) {
        let records = (next.executions || []).filter(record => Number.isInteger(record.index) && (record.index === -1 || next.conversation[record.index]?.role === 'user'));
        if (!records.length) records = [{ index: next.conversation.map(entry => entry.role).lastIndexOf('user'), status: next.status, step: next.step, tokens: next.tokens, events: next.events, legacy: true }];
        const latest = records[records.length - 1];
        if (progress.dataset.executionIndex !== String(latest.index)) { freezeProgress(); progress.open = false; }
        const indexes = new Set(records.map(record => record.index));
        for (const [index, element] of progressRecords) if (!indexes.has(index)) { if (element !== progress) element.remove(); progressRecords.delete(index); }
        for (const record of records) {
            const element = record === latest ? progress : progressRecords.get(record.index) || copyProgress();
            progressRecords.set(record.index, element); fillProgress(element, record === latest ? { ...record, status: next.status, step: next.step } : record);
        }
        return progressRecords;
    }

    function displayModel(model = '', label = '', selection = run?.selection) {
        if (label && label !== 'AI') return label;
        model ||= selection?.split('|').slice(1).join('|') || '';
        const matches = Object.entries(config.models || {}).filter(([id]) => id.endsWith(`|${model}`));
        return matches.length === 1 ? matches[0][1] : model || label || 'AI';
    }

    function placeExecutions(next, rows, partial) {
        const currentIndex = [...rows.keys()].at(-1);
        for (const [index, element] of rows) {
            const boundary = next.conversation.findIndex((entry, position) => position > index && entry.role === 'user');
            const reply = next.conversation.findIndex((entry, position) => position > index && (boundary === -1 || position < boundary) && entry.role === 'assistant');
            let target = reply >= 0 ? $(`[data-agent-message-index="${reply}"]`, messages) : index === currentIndex ? partial : null;
            if (!target) {
                target = $(`[data-agent-execution-view="${index}"]`, messages);
                if (!target) {
                    target = node('article', 'oyiso-agent-message is-assistant'); target.dataset.agentExecutionView = String(index);
                    target.append(node('strong', 'oyiso-agent-message-role'));
                    messages.insertBefore(target, boundary >= 0 ? $(`[data-agent-message-index="${boundary}"]`, messages) : null);
                }
                const record = next.executions?.find(record => record.index === index);
                $('.oyiso-agent-message-role', target).textContent = displayModel('', record?.model_label, index === currentIndex ? next.selection : '');
            }
            target.insertBefore(element, $('.oyiso-agent-message-content', target));
            if (element === progress) element.after(responseStatus);
        }
        for (const placeholder of messages.querySelectorAll('[data-agent-execution-view]')) if (!$('.oyiso-agent-progress', placeholder)) placeholder.remove();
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

    function showNotice(text, error = false, retry = null) {
        const failed = run?.status === 'failed' && failedRequest(run) ? run : null;
        if (failed) {
            if (!text) { text = failed.error || '执行失败，原消息已保留。'; error = true; }
            retry ||= () => retryFailedMessage(failed);
        }
        notice.textContent = text;
        if (text && retry) {
            const button = node('button', 'button button-small', '重试此消息'); button.type = 'button'; button.dataset.agentRetry = '';
            button.disabled = $('[data-agent-send]').disabled;
            button.addEventListener('click', retry); notice.append(button);
        }
        notice.classList.toggle('is-error', error);
        notice.hidden = !text;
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
        history?.setCurrent(id);
    }

    function renderContext() {
        if (!contextMeter) return;
        const selected = modelSelect.value;
        const model = config.contextModels?.[selected];
        const limit = Number.isSafeInteger(model?.limit) && model.limit > 0 ? model.limit : null;
        const usage = run?.context_usage?.selection === selected ? run.context_usage : null;
        const used = Number.isSafeInteger(usage?.input) && usage.input > 0 ? usage.input : null;
        const ratio = used !== null && limit !== null ? used / limit : null;
        const percent = ratio === null ? '—' : ratio > 0 && ratio < 0.001 ? '<0.1%' : `${Number((ratio * 100).toFixed(1))}%`;
        contextMeter.dataset.level = ratio === null ? 'unknown' : ratio >= 0.95 ? 'high' : ratio >= 0.8 ? 'warning' : 'normal';
        $('[data-agent-context-percent]', contextMeter).textContent = percent;
        $('.oyiso-agent-context-value', contextMeter).setAttribute('stroke-dashoffset', String(100 - Math.min(1, Math.max(0, ratio || 0)) * 100));
        const count = used !== null ? `最近输入：${used.toLocaleString()} Token` : '最近输入：—';
        const capacity = limit !== null ? `模型容量：${limit.toLocaleString()} Token` : '模型容量：未知';
        $('[data-agent-context-count]', contextMeter).textContent = count;
        $('[data-agent-context-limit]', contextMeter).textContent = capacity;
        const compacting = ['queued', 'running'].includes(run?.status) && run?.context_state?.phase === 'compacting';
        $('[data-agent-context-button]', contextMeter).setAttribute('aria-busy', String(compacting));
        $('[data-agent-context-button]', contextMeter).setAttribute('aria-label', `上下文用量${ratio === null ? '尚无法计算占比' : percent}。${count}。${capacity}。`);
    }

    function controls() {
        renderContext();
        const legacyProposals = $('[data-agent-legacy-proposals]');
        if (legacyProposals) legacyProposals.hidden = !$('[data-agent-changes]').childElementCount;
        if (refillConfirmation && !currentRefill()) closeRefillConfirmation();
        const active = run && ['queued', 'running'].includes(run.status);
        const ready = config.enabled && config.supported;
        const stopping = cancelling.has(runId);
        const sendButton = $('[data-agent-send]'), stopButton = $('[data-agent-cancel]');
        sendButton.disabled = !ready || !Object.hasOwn(config.models || {}, modelSelect.value) || loading || sending || deleting || changing.size > 0 || active || run?.status === 'cancelled' || !!messageEditor;
        sendButton.hidden = !!active;
        sendButton.classList.toggle('is-sending', sending);
        sendButton.setAttribute('aria-label', sending ? '正在发送' : '发送');
        sendButton.title = sending ? '正在发送' : '发送';
        sendButton.setAttribute('aria-busy', String(sending));
        stopButton.hidden = !active;
        stopButton.disabled = stopping;
        stopButton.setAttribute('aria-label', stopping ? '正在停止' : '停止回复');
        stopButton.title = stopping ? '正在停止' : '停止回复';
        const retry = $('[data-agent-retry]'); if (retry) retry.disabled = $('[data-agent-send]').disabled;
        modelSelect.disabled = !ready || loading || sending || deleting || changing.size > 0 || active;
        prompt.disabled = !ready || loading || sending || deleting || run?.status === 'cancelled';
        $('[data-agent-attach]').disabled = prompt.disabled;
        $('[data-agent-file]').disabled = prompt.disabled;
        document.querySelectorAll('[data-agent-attachments] button').forEach(button => { button.disabled = prompt.disabled; });
        $('[data-agent-new]').disabled = sending || deleting || changing.size > 0;
        $('[data-agent-refresh]').disabled = !runId || loading || sending || changing.size > 0;
        $('[data-agent-refresh]').setAttribute('aria-busy', String(refreshing));
        const pending = progress.dataset.executionIndex === 'pending';
        progressState.textContent = sending ? '发送中' : loading ? '读取中' : pending ? '未发送' : run?.status === 'running' ? (run.partial?.text ? '回复中' : '思考中') : run ? statuses[run.status] || run.status : '尚未开始';
        if (pending || !run) progressUsage.textContent = '';
        progress.hidden = !run && !sending && !loading && !pending;
        progress.dataset.status = pending ? sending ? 'queued' : 'failed' : run?.status || 'idle';
        const waiting = !loading && (sending || active) && (!run?.partial?.text || run?.completion_state === 'reviewing');
        responseStatus.hidden = !waiting;
        $('.oyiso-agent-progress-title', progress).hidden = false;
        progressState.hidden = waiting;
        let state = sending ? '正在发送…' : '正在思考…';
        if (active && run.status === 'queued') state = run.step > 0 ? '正在继续处理…' : '正在准备回复…';
        if (active && run.context_state?.phase === 'compacting') state = '正在整理较早的对话…';
        if (active && run.completion_state === 'reviewing') state = '正在核对任务结果…';
        if (stopping) state = '正在停止…';
        responseLabel.textContent = state;
        messages.setAttribute('aria-busy', String(!!(sending || active || loading)));
        syncMessageActions();
    }

    function canReviseMessages() {
        return run && /^[a-f0-9]{64}$/.test(run.revision || '') && config.enabled && config.supported && Object.hasOwn(config.models || {}, modelSelect.value)
            && !loading && !sending && !deleting && !changing.size && !['queued', 'running'].includes(run.status);
    }

    function syncMessageActions() {
        const ready = canReviseMessages();
        for (const button of messages.querySelectorAll('[data-agent-message-action]')) {
            if (button.dataset.agentMessageAction !== 'copy') button.disabled = !ready || !!messageEditor;
        }
        if (messageEditor) {
            messageEditor.input.disabled = sending;
            messageEditor.save.disabled = !ready || !messageEditor.input.value.trim();
            messageEditor.cancel.disabled = sending;
        }
        if (answerConfirmation && (answerConfirmation.id !== runId || answerConfirmation.revision !== run?.revision || !ready)) closeAnswerConfirmation();
    }

    function messageActions(item, role) {
        let actions = $('.oyiso-agent-message-actions', item);
        if (actions?.dataset.role === role) return;
        actions?.remove();
        actions = node('div', 'oyiso-agent-message-actions'); actions.dataset.role = role;
        const icons = { copy: 'copy', edit: 'pencil', regenerate: 'rotate-cw' };
        for (const [action, label] of [['copy', '复制消息'], role === 'user' ? ['edit', '编辑消息'] : ['regenerate', '重新回答']]) {
            const button = node('button', 'oyiso-agent-icon-button'); button.type = 'button'; button.title = label; button.setAttribute('aria-label', label);
            button.dataset.agentMessageAction = action;
            button.append(createIcon(icons[action]));
            button.addEventListener('click', () => {
                const index = Number(item.dataset.agentMessageIndex), entry = run?.conversation[index];
                if (!entry) return;
                if (action === 'copy') { copyMessage(entry.text, button); return; }
                if (!canReviseMessages() || messageEditor) return;
                const pending = { id: runId, index, revision: run.revision, trigger: button };
                if (action === 'edit') editMessage(pending, item, entry.text);
                else {
                    answerConfirmation = pending;
                    window.oyisoModalMotion.show(answerDialog);
                    $('[data-agent-answer-cancel]', answerDialog).focus();
                }
            });
            actions.append(button);
        }
        const feedback = node('span', 'screen-reader-text'); feedback.setAttribute('role', 'status'); actions.append(feedback);
        item.append(actions);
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
        button.title = '已复制'; button.setAttribute('aria-label', '已复制'); button.classList.add('is-copied');
        $('[role="status"]', button.parentElement).textContent = '已复制';
        setTimeout(() => { button.title = '复制消息'; button.setAttribute('aria-label', '复制消息'); button.classList.remove('is-copied'); if (button.isConnected) $('[role="status"]', button.parentElement).textContent = ''; }, 2000);
    }

    function closeMessageEditor(focus = true) {
        if (!messageEditor) return;
        const editor = messageEditor; messageEditor = null;
        editor.form.remove(); editor.item.classList.remove('is-editing');
        if (focus && editor.trigger.isConnected) editor.trigger.focus({ preventScroll: true });
        controls();
    }

    function editMessage(pending, item, text) {
        const form = node('div', 'oyiso-agent-message-editor');
        const input = node('textarea'); input.value = text; input.maxLength = 4000; input.rows = 4; input.setAttribute('aria-label', '编辑消息');
        const actions = node('div', 'oyiso-agent-message-editor-actions');
        const cancel = node('button', 'button', '取消'), save = node('button', 'button button-primary', '保存并重新发送');
        cancel.type = save.type = 'button'; cancel.dataset.agentEditCancel = ''; save.dataset.agentEditSave = '';
        actions.append(cancel, save); form.append(input, node('p', 'description', '将重新回答，并移除后续消息；已执行的站点修改会保留。'), actions);
        item.classList.add('is-editing'); item.append(form);
        messageEditor = { ...pending, item, form, input, cancel, save };
        cancel.addEventListener('click', () => closeMessageEditor());
        save.addEventListener('click', () => { if (!save.disabled) reviseMessage(pending, 'edit', input.value.trim()); });
        input.addEventListener('input', syncMessageActions);
        input.addEventListener('keydown', event => {
            if (event.key === 'Escape') { event.preventDefault(); event.stopPropagation(); if (!sending) closeMessageEditor(); }
            else if (event.key === 'Enter' && (event.ctrlKey || event.metaKey) && !event.isComposing) { event.preventDefault(); save.click(); }
        });
        input.addEventListener('change', event => event.stopPropagation());
        controls(); input.focus(); input.setSelectionRange(input.value.length, input.value.length);
    }

    function closeAnswerConfirmation() {
        const trigger = answerConfirmation?.trigger; answerConfirmation = null;
        if (answerDialog?.open) window.oyisoModalMotion.hide(answerDialog, () => { if (panelOpen) (trigger?.isConnected ? trigger : prompt).focus({ preventScroll: true }); });
    }

    answerDialog?.querySelectorAll('[data-agent-answer-close], [data-agent-answer-cancel]').forEach(button => button.addEventListener('click', closeAnswerConfirmation));
    answerDialog?.addEventListener('cancel', event => { event.preventDefault(); closeAnswerConfirmation(); });
    answerDialog?.addEventListener('keydown', event => { if (event.key === 'Escape') event.stopPropagation(); });
    answerDialog?.querySelector('[data-agent-answer-confirm]').addEventListener('click', () => {
        const pending = answerConfirmation; closeAnswerConfirmation();
        if (pending) reviseMessage(pending, 'regenerate');
    });

    async function reviseMessage(pending, action, text) {
        if (!canReviseMessages() || pending.id !== runId) return;
        if (pending.revision !== run.revision) { showNotice('对话已更新，请刷新后重试。', true); return; }
        const id = runId, sequence = ++sendSequence;
        let accepted = false;
        const accept = next => {
            if (accepted || id !== runId) return;
            accepted = true; closeMessageEditor(false); run = null; version = ''; parkProgress();
            forgetModel(id); remember(id);
        };
        const receiver = liveReceiver(accept), controller = new AbortController();
        const timeout = setTimeout(() => controller.abort(), 180000);
        clearTimeout(timer); pollController?.abort(); ++pollRevision;
        sending = true; controls(); renderChanges(run.changes);
        try {
            const pageContext = window.oyisoAgentPage?.snapshot();
            const body = JSON.stringify({ action, revision: pending.revision, selection: modelSelect.value, ...(action === 'edit' ? { message: text } : {}), ...(pageContext ? { page_context: JSON.stringify(pageContext) } : {}) });
            const next = await api(`runs/${id}/messages/${pending.index}`, { method: 'POST', body, signal: controller.signal, live: receiver.event });
            accept(next);
            if (id === runId && sequence === sendSequence) render(next, true);
        } catch (error) {
            if (id === runId) showNotice(error.name === 'AbortError' ? '回复连接超时，请刷新查看对话进度。' : error.message, true);
        } finally {
            clearTimeout(timeout); receiver.close();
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
    const writePermissionNotice = '此工具未获写入授权，请在 AI Agent 的工具权限中授权并保存。';

    function currentEditor(postId, page = window.oyisoAgentPage?.snapshot()) {
        return postId > 0 && page?.post_id === postId && page.editor !== 'frontend';
    }

    function editorReview(postId, change) {
        const page = window.oyisoAgentPage?.snapshot();
        const inEditor = currentEditor(postId, page);
        const expected = change.editor_before || change.before;
        const saved = change.saved || change.before;
        const fields = Object.keys(change.after).filter(key => change.after[key] !== change.before[key] || change.status === 'filled' && change.after[key] !== saved[key]);
        const baselines = change.status === 'filled'
            ? [expected, saved, change.after].map(snapshot => Object.fromEntries(fields.map(key => [key, snapshot[key]])))
            : [expected];
        return { inEditor, changed: inEditor && !baselines.some(snapshot => Object.entries(snapshot).every(([key, value]) => page.fields[key] === value)) };
    }

    const proposalStates = { confirmed: '已确认，等待执行', executing: '正在保存并核对', awaiting_save: '等待编辑器保存', verified: '已核对保存内容', needs_review: '待人工核对', blocked: '权限变更，未执行' };
    const proposalLabel = change => change.status !== 'reverted' && proposalStates[change.workflow?.phase];
    const canFillProposal = change => !change.workflow || ['pending', 'awaiting_save'].includes(change.workflow.phase);
    const awaitingEditorSave = data => data?.status !== 'cancelled' && [...(data?.changes || []), ...(data?.content_changes || [])].some(change => change.workflow?.phase === 'awaiting_save' && ['pending', 'filled'].includes(change.status));

    function renderChanges(changes) {
        const container = $('[data-agent-changes]');
        const disclosures = new Map();
        for (const card of panel.querySelectorAll('[data-agent-proposal-id]')) {
            for (const detail of card.querySelectorAll('details')) disclosures.set(`${card.dataset.agentProposalKind}:${card.dataset.agentProposalId}:${card.dataset.status}:${$('summary', detail)?.textContent}`, detail.open);
        }
        const previousHistory = $('[data-agent-content-history]', container);
        const historyOpen = previousHistory?.open && previousHistory.dataset.agentContentHistory === String(runId);
        messages.querySelectorAll('[data-agent-message-changes]').forEach(slot => slot.remove());
        container.replaceChildren();
        const categoryHeading = (text, kind) => { const heading = node('h3', '', text); heading.dataset.agentChangeHeading = kind; return heading; };
        const tagCard = (section, item, kind) => {
            section.dataset.agentProposalKind = kind;
            section.dataset.agentProposalId = item.id; section.dataset.status = item.status;
            if (Number.isInteger(item.message_index) && run?.conversation[item.message_index]?.role === 'assistant') section.dataset.agentProposalMessage = String(item.message_index);
        };
        const visible = changes.filter(change => !['superseded', 'cancelled'].includes(change.status));
        if (visible.length) container.append(categoryHeading(visible.some(change => change.type === 'trash') ? '商品操作' : '商品修改', 'product'));
        for (const change of visible) {
            const section = node('section', 'oyiso-agent-change');
            tagCard(section, change, 'product');
            const heading = node('div', 'oyiso-agent-change-heading');
            heading.append(node('h4', '', `${change.name}（#${change.product_id}）`));
            const state = change.type === 'trash' ? { pending: '等待确认', applied: '已移入回收站', reverted: '已恢复', dismissed: '已取消' } : { pending: '尚未保存', applied: '已保存', reverted: '已撤回', filled: '已填入编辑器，尚未保存' };
            heading.append(node('span', 'description', proposalLabel(change) || state[change.status] || change.status));
            section.append(heading);
            if (['blocked', 'needs_review'].includes(change.workflow?.phase)) section.append(node('p', 'description', change.workflow.notice));
            if (change.type === 'trash') {
                const states = { publish: '已发布', private: '私密', draft: '草稿', pending: '待审核', future: '定时发布' };
                section.append(node('p', 'description', 'SKU：' + (change.sku || '未设置') + ' · 原状态：' + (states[change.previous_status] || change.previous_status || '未知') + ' · 关联变体：' + (change.variation_count || 0)));
                section.append(node('p', '', change.reason || ''));
                if (change.status === 'pending') section.append(node('p', 'description', mayWrite('oyiso/apply-product-trash') ? '确认后移入回收站，商品及关联变体从前台下架，图片和历史订单保留。' : writePermissionNotice));
                if (change.status === 'applied' && !mayWrite('oyiso/revert-product-trash')) section.append(node('p', 'description', writePermissionNotice));
                if (change.status === 'pending' || change.status === 'applied') {
                    const actions = node('div', 'oyiso-agent-product-actions');
                    for (const [action, label] of change.status === 'pending' ? [['dismiss', '不删除'], ['apply', '移入回收站']] : [['restore', '恢复商品']]) {
                        const button = node('button', 'button' + (action === 'apply' ? ' oyiso-button-danger' : ''), label);
                        button.type = 'button';
                        const permission = action === 'restore' ? 'oyiso/revert-product-trash' : 'oyiso/apply-product-trash';
                        button.disabled = !config.enabled || (action !== 'dismiss' && !mayWrite(permission)) || ['queued', 'running'].includes(run.status) || (action !== 'restore' && run.status === 'cancelled') || changing.has(change.id) || sending;
                        button.addEventListener('click', () => action === 'apply' ? confirmProductTrash(change, button) : applyChange(change.id, action));
                        actions.append(button);
                    }
                    section.append(actions);
                }
                container.append(section);
                continue;
            }
            for (const [name, after] of Object.entries(change.after)) {
                const before = change.before[name] || '';
                if (before === after) continue;
                const detail = node('details', 'oyiso-agent-field-diff');
                detail.open = change.status === 'pending';
                detail.append(node('summary', '', fields[name] || name));
                const columns = node('div', 'oyiso-agent-diff-columns');
                const previews = [];
                const isHtml = ['description', 'short_description'].includes(name);
                for (const [label, value] of [['原内容', before], ['拟修改', after]]) {
                    const column = node('div');
                    const preview = node('pre', '', (isHtml ? contentText(value) : value) || '（空）');
                    previews.push([preview, value]);
                    column.append(node('p', 'description', label), preview);
                    columns.append(column);
                }
                if (isHtml) {
                    const label = node('label', 'oyiso-agent-source-toggle');
                    const toggle = node('input'); toggle.type = 'checkbox';
                    label.append(toggle, document.createTextNode('查看 HTML'));
                    toggle.addEventListener('change', event => {
                        event.stopPropagation();
                        for (const [preview, value] of previews) preview.textContent = (toggle.checked ? value : contentText(value)) || '（空）';
                    });
                    toggle.addEventListener('keypress', event => event.stopPropagation());
                    detail.append(label);
                }
                detail.append(columns);
                section.append(detail);
            }
            const canFill = canFillProposal(change) && currentEditor(change.product_id) && ['pending', 'filled'].includes(change.status);
            const canApply = change.status === 'pending' && (!change.workflow || change.workflow.phase === 'pending') && !canFill;
            if (canApply || canFill || change.status === 'applied') {
                const action = change.status === 'applied' ? 'revert' : 'apply';
                const button = node('button', `button ${action === 'apply' ? 'button-primary' : ''}`, action === 'apply' ? '应用修改' : '撤回修改');
                button.type = 'button';
                if (!mayWrite(`oyiso/${action}-product-update`)) section.append(node('p', 'description', writePermissionNotice));
                button.disabled = !config.enabled || !mayWrite(`oyiso/${action}-product-update`) || ['queued', 'running'].includes(run.status) || (action === 'apply' && run.status === 'cancelled') || changing.has(change.id) || sending;
                button.addEventListener('click', () => applyChange(change.id, action));
                if (canApply || change.status === 'applied') section.append(button);
                if (canFill) {
                    const review = editorReview(change.product_id, change);
                    if (review.changed) section.append(node('p', 'description', '当前内容已更新，可以按原要求重新生成预览。'));
                    const fill = node('button', 'button button-primary', review.changed ? '按当前内容重新生成' : change.status === 'filled' ? '重新填入当前编辑器' : '填入当前编辑器'); fill.type = 'button'; fill.disabled = button.disabled;
                    if (review.changed) fill.dataset.agentRegenerate = change.id;
                    fill.addEventListener('click', () => review.changed ? regenerate(change, 'product') : requestEditorFill(change, 'product', fill)); section.append(fill);
                }
            }
            container.append(section);
        }
        const contentChanges = (run?.content_changes || []).filter(change => !['superseded', 'cancelled', 'dismissed'].includes(change.status));
        const latestContent = new Map();
        for (const change of contentChanges) if (!Number.isInteger(change.message_index) && change.post_id > 0 && change.kind !== 'draft') latestContent.set(change.post_id, change);
        const historical = new Set(contentChanges.filter(change => !Number.isInteger(change.message_index) && change.post_id > 0 && change.kind !== 'draft' && latestContent.get(change.post_id) !== change && ['filled', 'applied', 'reverted'].includes(change.status)));
        let contentHistory;
        if (historical.size) {
            contentHistory = node('details', 'oyiso-agent-change-history');
            contentHistory.dataset.agentContentHistory = String(runId);
            contentHistory.open = !!historyOpen;
            contentHistory.append(node('summary', '', `历史方案（${historical.size}）`));
        }
        if (contentChanges.length) container.append(categoryHeading('文章与页面', 'content'));
        for (const change of contentChanges) {
            const section = node('section', 'oyiso-agent-change');
            tagCard(section, change, 'content');
            section.dataset.agentContentChange = change.id;
            section.dataset.status = change.status;
            const heading = node('div', 'oyiso-agent-change-heading');
            const states = { pending: '尚未保存', applied: change.kind === 'draft' ? '草稿已创建' : '已保存', filled: '已填入编辑器，尚未保存', reverted: '已撤回' };
            const title = node('h4', '', change.title || '未命名');
            title.append(node('span', 'oyiso-agent-change-id', change.post_id ? `（#${change.post_id}）` : '（新草稿）'));
            heading.append(title, node('span', 'oyiso-agent-change-status', proposalLabel(change) || states[change.status] || change.status));
            section.append(heading);
            if (['blocked', 'needs_review'].includes(change.workflow?.phase)) section.append(node('p', 'description', change.workflow.notice));
            for (const [field, after] of Object.entries(change.after)) {
                const before = change.before[field] || '';
                if (before === after) continue;
                const detail = node('details', 'oyiso-agent-field-diff'); detail.open = change.status === 'pending';
                detail.append(node('summary', '', ({ title: '标题', content: '正文', excerpt: '摘要', ...fields })[field] || field));
                const columns = node('div', 'oyiso-agent-diff-columns');
                for (const [label, value] of [['原内容', before], ['拟修改', after]]) {
                    const column = node('div'); column.append(node('p', 'description', label), node('pre', '', (['content', 'excerpt'].includes(field) ? contentText(value) : value) || '（空）')); columns.append(column);
                }
                detail.append(columns); section.append(detail);
            }
            const footer = node('div', 'oyiso-agent-change-footer');
            const { inEditor, changed } = editorReview(change.post_id, change);
            const canFill = inEditor && canFillProposal(change) && change.kind !== 'draft';
            const canApply = change.status === 'pending' && (!change.workflow || change.workflow.phase === 'pending');
            if (canApply || canFill && ['pending', 'filled'].includes(change.status) || change.status === 'applied' && change.kind !== 'draft') {
                const actions = node('div', 'oyiso-agent-content-actions');
                const permission = change.kind === 'draft' ? 'oyiso/create-post-draft' : change.status === 'applied' ? 'oyiso/revert-post-update' : 'oyiso/apply-post-update';
                if (!mayWrite(permission)) footer.append(node('p', 'description', writePermissionNotice));
                const separateDraft = change.kind === 'draft' && window.oyisoAgentPage?.snapshot().post_id > 0;
                if (separateDraft) footer.append(node('p', 'description', '此方案将另外创建一份独立草稿。'));
                if (inEditor && ['pending', 'filled'].includes(change.status) && change.kind !== 'draft') footer.append(node('p', 'description', changed ? '当前内容已更新，可以按原要求重新生成预览。' : '填入后请检查内容，再使用 WordPress 的保存按钮。'));
                const editorAction = changed ? ['regenerate', '按当前内容重新生成'] : ['editor', change.status === 'filled' ? '重新填入当前编辑器' : '填入当前编辑器'];
                const options = change.status === 'filled' ? [editorAction] : change.status === 'applied' ? [['revert', '撤回修改']] : change.kind === 'draft' ? [['apply', separateDraft ? '另外创建草稿' : '创建草稿'], ['dismiss', '取消']] : [inEditor ? editorAction : ['apply', '保存到站点'], ['dismiss', '取消']];
                for (const [action, label] of options) {
                    const button = node('button', 'button' + (action === 'apply' ? ' button-primary' : ''), label); button.type = 'button';
                    button.disabled = !config.enabled || action !== 'dismiss' && !mayWrite(permission) || ['queued', 'running', 'cancelled'].includes(run.status) || changing.has(change.id) || sending;
                    if (action === 'regenerate') button.dataset.agentRegenerate = change.id;
                    button.addEventListener('click', () => action === 'regenerate' ? regenerate(change) : action === 'editor' ? requestEditorFill(change, 'post', button) : applyContent(change, action)); actions.append(button);
                }
                footer.append(actions);
            }
            if (change.url) { const link = node('a', 'button', '打开草稿'); link.href = change.url; link.target = '_blank'; link.rel = 'noopener noreferrer'; footer.append(link); }
            if (footer.childNodes.length) section.append(footer);
            (historical.has(change) ? contentHistory : container).append(section);
        }
        if (contentHistory) container.append(contentHistory);
        const actions = (run?.mcp_actions || []).filter(action => action.status !== 'cancelled');
        if (actions.some(action => !action.orders)) container.append(categoryHeading('插件操作', 'mcp'));
        if (actions.some(action => action.orders)) container.append(categoryHeading('订单修改', 'orders'));
        for (const action of actions) {
            const section = node('section', 'oyiso-agent-change');
            tagCard(section, action, action.orders ? 'orders' : 'mcp');
            const heading = node('div', 'oyiso-agent-change-heading');
            const states = { pending: '等待确认', executing: '已提交执行，请核对实际结果', completed: '已执行', dismissed: '已取消', failed: '执行失败，请先核对实际结果' };
            heading.append(node('h4', '', action.label), node('span', 'description', states[action.status] || action.status));
            section.append(heading);
            if (action.orders) {
                const scroll = node('div', 'oyiso-agent-order-preview');
                const table = node('table');
                const head = node('thead'); const labels = node('tr');
                for (const label of ['订单', '修改前', '修改为', '结果']) { const th = node('th', '', label); th.scope = 'col'; labels.append(th); }
                head.append(labels); table.append(head);
                const body = node('tbody');
                const results = { applied: '已修改', unchanged: '无需修改', executing: '核对中', needs_review: '请核对' };
                for (const item of action.orders.items) {
                    const row = node('tr');
                    const actual = item.actual_status === item.before ? item.before_label : item.actual_status === item.after ? item.after_label : item.actual_status;
                    const outcome = item.result === 'needs_review' && actual ? `请核对：${actual}` : results[item.result] || (action.status === 'pending' ? '待确认' : '未执行');
                    for (const value of [`#${item.number || item.id}`, item.before_label || item.before, item.after_label || item.after, outcome]) row.append(node('td', '', value));
                    if (item.actual_status) row.lastChild.title = `实际状态：${item.actual_status}`;
                    body.append(row);
                }
                table.append(body); scroll.append(table); section.append(scroll);
            } else if (action.plugin) {
                const preview = node('dl', 'oyiso-agent-plugin-preview');
                const state = value => ({ active: '已启用', inactive: '已停用', network_active: '网络启用' })[value] || value;
                for (const [label, value] of [['插件标识', action.plugin.file], ['版本', action.plugin.version || '未标注'], ['状态变化', `${state(action.plugin.before)} → ${state(action.plugin.after)}`]]) preview.append(node('dt', '', label), node('dd', '', value));
                section.append(preview);
            } else {
                section.append(node('p', 'description', action.name));
                const detail = node('details', 'oyiso-agent-field-diff');
                detail.open = action.status === 'pending';
                detail.append(node('summary', '', '操作参数'));
                let parameters = action.input_json;
                try { parameters = JSON.stringify(JSON.parse(parameters), null, 2); } catch { /* Show stored text if an old record is malformed. */ }
                detail.append(node('pre', 'oyiso-agent-mcp-result', parameters));
                section.append(detail);
            }
            if (action.result) {
                const result = node('details', 'oyiso-agent-field-diff');
                result.append(node('summary', '', '执行结果'), node('pre', 'oyiso-agent-mcp-result', action.result));
                section.append(result);
            }
            if (action.status === 'pending') {
                const operation = action.plugin?.after === 'active' ? '启用' : '停用';
                section.append(node('p', 'description', mayWrite(action.name) ? action.orders ? '仅修改以上订单的状态，不执行收款或退款。确认后会触发 WooCommerce 状态变更流程，可能发送订单通知。' : action.plugin ? `确认后将${operation}此插件，可能影响站点相关功能。` : '确认后将调用此工具修改站点。' : writePermissionNotice));
                const buttons = node('div', 'oyiso-agent-mcp-actions');
                for (const [decision, label] of [['dismiss', '取消'], ['execute', action.orders ? `确认修改 ${action.orders.items.length} 个订单` : action.plugin ? `确认${operation}` : '确认执行']]) {
                    const button = node('button', `button${decision === 'execute' ? ' button-primary' : ''}`, changing.has(action.id) ? '处理中…' : label);
                    button.type = 'button';
                    button.disabled = !config.enabled || (decision === 'execute' && !mayWrite(action.name)) || ['queued', 'running', 'cancelled'].includes(run.status) || changing.has(action.id) || sending;
                    button.addEventListener('click', () => applyChange(action.id, decision, 'mcp'));
                    buttons.append(button);
                }
                section.append(buttons);
            }
            container.append(section);
        }
        const headings = new Map(Array.from(container.querySelectorAll(':scope > [data-agent-change-heading]'), heading => [heading.dataset.agentChangeHeading, heading.textContent]));
        for (const card of Array.from(container.querySelectorAll(':scope > [data-agent-proposal-message]'))) {
            const owner = $(`[data-agent-message-index="${card.dataset.agentProposalMessage}"]`, messages);
            if (!owner) continue;
            let slot = $('[data-agent-message-changes]', owner);
            if (!slot) { slot = node('div', 'oyiso-agent-message-changes'); slot.dataset.agentMessageChanges = ''; owner.append(slot); }
            const kind = card.dataset.agentProposalKind;
            if (!$(`[data-agent-change-heading="${kind}"]`, slot)) slot.append(categoryHeading(headings.get(kind) || '操作方案', kind));
            slot.append(card);
        }
        for (const heading of container.querySelectorAll(':scope > [data-agent-change-heading]')) {
            if (!$(`[data-agent-proposal-kind="${heading.dataset.agentChangeHeading}"]`, container)) heading.remove();
        }
        for (const card of panel.querySelectorAll('[data-agent-proposal-id]')) {
            for (const detail of card.querySelectorAll('details')) {
                const key = `${card.dataset.agentProposalKind}:${card.dataset.agentProposalId}:${card.dataset.status}:${$('summary', detail)?.textContent}`;
                if (disclosures.has(key)) detail.open = disclosures.get(key);
            }
        }
        const legacy = $('[data-agent-legacy-proposals]'); if (legacy) legacy.hidden = !container.childElementCount;
    }

    function confirmProductTrash(change, trigger) {
        if (!mayWrite('oyiso/apply-product-trash') || !productDialog || changing.has(change.id) || !run?.changes.some(item => item.id === change.id && item.type === 'trash' && item.status === 'pending') || ['queued', 'running', 'cancelled'].includes(run.status)) return;
        productConfirmation = { runId, proposal: change.id, trigger };
        $('[data-agent-product-description]', productDialog).textContent = '确定将“' + change.name + '”（#' + change.product_id + '，SKU：' + (change.sku || '未设置') + '）及其 ' + (change.variation_count || 0) + ' 个关联变体移入回收站？';
        window.oyisoModalMotion.show(productDialog);
        $('[data-agent-product-cancel]', productDialog).focus();
    }

    function closeProductConfirmation() {
        if (!productDialog) return;
        const trigger = productConfirmation?.trigger;
        productConfirmation = null;
        window.oyisoModalMotion.hide(productDialog, () => {
            if (trigger?.isConnected) trigger.focus();
            else if (panelOpen) prompt.focus();
        });
    }

    productDialog?.querySelectorAll('[data-agent-product-close], [data-agent-product-cancel]').forEach(button => button.addEventListener('click', closeProductConfirmation));
    productDialog?.addEventListener('cancel', event => { event.preventDefault(); closeProductConfirmation(); });
    productDialog?.addEventListener('keydown', event => { if (event.key === 'Escape') event.stopPropagation(); });
    productDialog?.querySelector('[data-agent-product-confirm]').addEventListener('click', () => {
        const pending = productConfirmation;
        if (!pending) return;
        closeProductConfirmation();
        if (pending.runId === runId && run?.changes.some(change => change.id === pending.proposal && change.type === 'trash' && change.status === 'pending')) applyChange(pending.proposal, 'trash');
    });

    function currentRefill() {
        const pending = refillConfirmation;
        if (!pending || pending.runId !== runId || !panelOpen || loading || sending || deleting || changing.size || !config.enabled || !config.supported || ['queued', 'running', 'cancelled'].includes(run?.status)) return;
        if (!mayWrite(`oyiso/apply-${pending.kind === 'product' ? 'product' : 'post'}-update`)) return;
        const change = (pending.kind === 'product' ? run?.changes : run?.content_changes)?.find(change => change.id === pending.proposal && change.status === 'filled' && canFillProposal(change));
        const postId = pending.kind === 'product' ? change?.product_id : change?.post_id;
        if (postId === pending.postId && currentEditor(postId)) return change;
    }

    function closeRefillConfirmation() {
        const trigger = refillConfirmation?.trigger;
        refillConfirmation = null;
        if (!refillDialog?.open) return;
        window.oyisoModalMotion.hide(refillDialog, () => {
            if (panelOpen && trigger?.isConnected) trigger.focus();
            else if (panelOpen) prompt.focus();
        });
    }

    function requestEditorFill(change, kind, trigger) {
        const current = (kind === 'product' ? run?.changes : run?.content_changes)?.find(item => item.id === change.id);
        if (current?.status === 'pending') { fillEditor(current, kind); return; }
        if (current?.status !== 'filled' || !canFillProposal(current) || !refillDialog) return;
        refillConfirmation = { runId, proposal: current.id, kind, postId: kind === 'product' ? current.product_id : current.post_id, trigger };
        if (!currentRefill()) { refillConfirmation = null; return; }
        $('[data-agent-refill-description]', refillDialog).textContent = `确认将“${current.title || current.name || '未命名'}”（#${refillConfirmation.postId}）的方案内容重新填入当前编辑器？`;
        window.oyisoModalMotion.show(refillDialog);
        $('[data-agent-refill-cancel]', refillDialog).focus();
    }

    refillDialog?.querySelectorAll('[data-agent-refill-close], [data-agent-refill-cancel]').forEach(button => button.addEventListener('click', closeRefillConfirmation));
    refillDialog?.addEventListener('cancel', event => { event.preventDefault(); closeRefillConfirmation(); });
    refillDialog?.addEventListener('keydown', event => { if (event.key === 'Escape') event.stopPropagation(); });
    refillDialog?.querySelector('[data-agent-refill-confirm]').addEventListener('click', () => {
        const change = currentRefill(), pending = refillConfirmation;
        closeRefillConfirmation();
        if (change && pending) fillEditor(change, pending.kind);
    });

    function render(next, animate = false) {
        if (next.id !== runId) return;
        const nearBottom = scroll.scrollHeight - scroll.scrollTop - scroll.clientHeight < 90;
        const active = ['queued', 'running'].includes(next.status);
        // Unsent choices belong to the conversation; active tasks use the server's model.
        if (active && (!run || !['queued', 'running'].includes(run.status))) forgetModel(next.id);
        if (!run || sending || active && modelSelect.value !== next.selection) {
            const selected = active ? next.selection : modelFor(next.id, next.selection);
            if (typeof selected === 'string') populateModels(config.models, selected);
        }
        const previous = run;
        run = next;
        if (next.status === 'cancelled') liveRuns.delete(next.id);
        if (next.status === 'failed') restoreFailedDraft(next);
        const executionRows = renderExecutions(next);
        controls();
        if (next.error || next.status === 'failed') showNotice(!next.selection && next.error.startsWith('尚无可用的工具调用模型') ? '此对话尚未选择模型。请在下方选择已添加的模型后重新发送。' : next.error || '执行失败，原消息已保留。', true, next.status === 'failed' && failedRequest(next) ? () => retryFailedMessage(next) : null);
        else if (next.status === 'cancelled') showNotice('任务已取消，后续步骤和待审核修改已停止。可新建对话继续。');
        else showNotice('');
        const signature = JSON.stringify([next.conversation, next.events, next.changes, next.content_changes, next.mcp_actions]);
        const conversationSignature = JSON.stringify([next.conversation, [...executionRows.keys()]]);
        let partial = $('[data-agent-partial]', messages);
        if (!version || conversationSignature !== conversationVersion) {
            conversationVersion = conversationSignature;
            composer?.syncFiles(next.conversation.flatMap(entry => entry.attachments || []));
            const fragment = document.createDocumentFragment();
            const updated = [];
            const legacyModels = [...new Set(next.events.filter(event => event.label === '模型已响应' && event.detail).map(event => event.detail))];
            for (const [index, entry] of next.conversation.entries()) {
                const isUser = entry.role === 'user';
                const last = index === next.conversation.length - 1;
                const fromPartial = !isUser && last && partial && previous?.partial?.text && entry.text.startsWith(previous.partial.text);
                const item = (fromPartial ? partial : $(`[data-agent-message-index="${index}"]`, messages)) || node('article', `oyiso-agent-message is-${isUser ? 'user' : 'assistant'}`);
                if (fromPartial) { item.removeAttribute('data-agent-partial'); item.classList.remove('is-streaming'); partial = null; }
                item.classList.toggle('is-user', isUser); item.classList.toggle('is-assistant', !isUser);
                item.dataset.agentMessageIndex = String(index);
                const model = displayModel(entry.model || (legacyModels.length === 1 ? legacyModels[0] : ''), entry.model_label);
                const entrySignature = JSON.stringify([entry, model]);
                if (messageEntries.get(item) !== entrySignature) {
                    let role = $('.oyiso-agent-message-role', item), content = $('.oyiso-agent-message-content', item);
                    if (!role) { role = node('strong', 'oyiso-agent-message-role'); item.append(role); }
                    if (!content) { content = node('div', 'oyiso-agent-message-content'); item.append(content); }
                    role.textContent = isUser ? '我' : model;
                    if (!isUser && window.oyisoAgentMarkdown) updated.push(() => window.oyisoAgentMarkdown(content, entry.text, { animate: animate && last, scroll }));
                    else { content.replaceChildren(); messageText(content, entry.text); }
                    $('.oyiso-agent-message-attachments', item)?.remove();
                    composer?.renderFiles(item, entry.attachments);
                    messageEntries.set(item, entrySignature);
                }
                fragment.append(item);
                messageActions(item, entry.role);
            }
            if (!next.conversation.length && !next.partial?.text && !active) fragment.append(empty.cloneNode(true));
            if (next.partial?.text && partial) fragment.append(partial);
            messages.replaceChildren(fragment);
            updated.forEach(paint => paint());
        }
        if (signature !== version) {
            version = signature;
            renderChanges(next.changes);
        }
        if (next.partial?.text) {
            if (!next.conversation.length) $('.oyiso-agent-empty', messages)?.remove();
            if (!partial) {
                partial = node('article', 'oyiso-agent-message is-assistant'); partial.dataset.agentPartial = '';
                partial.append(node('strong', 'oyiso-agent-message-role'), node('div', 'oyiso-agent-message-content'));
                messages.append(partial);
            }
            $('.oyiso-agent-message-role', partial).textContent = displayModel(next.partial.model, next.partial.model_label || next.executions?.at(-1)?.model_label);
            const partialContent = $('.oyiso-agent-message-content', partial);
            if (window.oyisoAgentMarkdown) window.oyisoAgentMarkdown(partialContent, next.partial.text, { streaming: active, animate, scroll });
            else partialContent.textContent = next.partial.text;
            partial.classList.toggle('is-streaming', ['queued', 'running'].includes(next.status));
        } else { partial?.remove(); partial = null; }
        placeExecutions(next, executionRows, partial);
        syncMessageActions();
        if (nearBottom) scroll.scrollTop = scroll.scrollHeight;
    }

    function drive(id) {
        if (stepping.has(id) || liveRuns.has(id)) return;
        stepping.add(id);
        const receiver = liveReceiver();
        const revision = pollRevision;
        const controller = new AbortController();
        const timeout = setTimeout(() => controller.abort(), 180000);
        api(`runs/${id}/step`, { method: 'POST', body: '{}', signal: controller.signal, live: receiver.event })
            .then(data => { if (id === runId && revision === pollRevision && panelOpen) render(data, true); })
            .catch(error => {
                if (id !== runId || revision !== pollRevision || !panelOpen || error.name === 'AbortError') return;
                if (error.status === 404 && error.code === 'agent_task_missing') unavailableRun(id);
                else showNotice(error.message, true);
            })
            .finally(() => {
                clearTimeout(timeout); receiver.close(); stepping.delete(id);
                if (id === runId && panelOpen && (['queued', 'running'].includes(run?.status) || awaitingEditorSave(run))) { clearTimeout(timer); timer = setTimeout(poll, 700); }
            });
    }

    function unavailableRun(id) {
        liveRuns.delete(id); liveOwners.delete(id);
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
                if (!run) { messages.replaceChildren(node('p', 'description', '暂时无法加载对话，请点击右上角刷新重试。')); messages.setAttribute('aria-busy', 'false'); }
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
        $('[data-agent-pending]', messages)?.remove();
        $('.oyiso-agent-empty', messages)?.remove();
        const pending = node('article', 'oyiso-agent-message is-user'); pending.dataset.agentPending = '';
        pending.append(node('strong', 'oyiso-agent-message-role', '我'));
        const pendingText = node('div', 'oyiso-agent-message-content'); messageText(pendingText, message); pending.append(pendingText);
        if (files.length) pending.append(node('span', 'description', files.map(file => file.name).join('、')));
        messages.append(pending);
        freezeProgress(); progress.dataset.executionIndex = 'pending'; progress.open = false;
        progressEvents.replaceChildren(); progressUsage.textContent = ''; progressVersions.delete(progress);
        const response = node('article', 'oyiso-agent-message is-assistant'); response.dataset.agentExecutionView = 'pending';
        response.append(node('strong', 'oyiso-agent-message-role', config.models?.[modelSelect.value] || 'AI'), progress, responseStatus);
        messages.append(response);
        let accepted = false, sentId = 0;
        const accept = next => {
            if (accepted) return;
            accepted = true; sentId = next.id;
            sendingDraft = undefined;
            if (!keepDraft) forgetDraft(source);
            runId = next.id; run = null; version = '';
            if (!keepDraft) { composer?.switchTo(runId); prompt.value = ''; composer?.resize(); }
            remember(runId); rememberDraft();
            sending = false; controls(); scroll.scrollTop = scroll.scrollHeight;
        };
        const receiver = liveReceiver(accept);
        const controller = new AbortController();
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
                body = new FormData(); body.append('message', message); body.append('run_id', String(runId)); body.append('selection', modelSelect.value); files.forEach(file => body.append('files[]', file, file.name));
                if (pageContext) body.append('page_context', JSON.stringify(pageContext));
            } else body = JSON.stringify({ message, run_id: runId, selection: modelSelect.value, ...(pageContext ? { page_context: JSON.stringify(pageContext) } : {}) });
            const next = await api('runs', { method: 'POST', body, signal: controller.signal, live: receiver.event });
            if (!accepted) accept(next);
            if (sentId === runId && sequence === sendSequence && panelOpen) render(next, true);
        } catch (error) { if (!sentId || sentId === runId) showNotice(error.name === 'AbortError' ? '回复连接超时，正在重新读取对话进度。' : error.message, true); }
        finally {
            clearTimeout(timeout); receiver.close();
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
        if (change.status !== 'pending' || !mayWrite(`oyiso/apply-${kind === 'product' ? 'product' : 'post'}-update`) || $('[data-agent-send]').disabled) return;
        if (!currentEditor(postId)) { showNotice('请在对应的内容编辑页重新生成方案。', true); return; }
        const labels = { title: '标题', content: '正文', excerpt: '摘要', ...fields };
        const affected = Object.entries(change.after).filter(([key, value]) => value !== change.before[key]).map(([key]) => labels[key] || '内容').join('、');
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

    async function fillEditor(change, kind = 'post') {
        if (changing.has(change.id)) return;
        const id = runId;
        changing.add(change.id); controls(); renderChanges(run.changes);
        try {
            const payload = await api(`runs/${id}/content/${change.id}`, { method: 'POST', body: JSON.stringify({ action: 'editor', kind }) });
            if (id !== runId) return;
            if (!window.oyisoAgentPage) throw new Error('请在对应的内容编辑页使用此操作。');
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
        runId = id;
        run = null;
        version = '';
        parkProgress();
        remember(id);
        showConversationLoading();
        progressEvents.replaceChildren(); progressVersions.delete(progress);
        $('[data-agent-changes]').replaceChildren();
        prompt.value = draftFor(id);
        composer?.switchTo(id);
        rememberDraft();
        initialNotice();
        setPanel(true);
    }

    function loadLists() { history?.reload(); }

    panel.querySelectorAll('a[data-agent-tab]').forEach(link => {
        link.addEventListener('click', event => {
            if (event.defaultPrevented || event.button !== 0 || event.ctrlKey || event.metaKey || event.shiftKey || event.altKey || (link.target && link.target !== '_self')) return;
            const target = new URL(link.href);
            const current = new URL(window.location.href);
            const settings = document.querySelector('.csf-options[data-unique="oyiso"]');
            const tab = settings?.querySelector(`.csf-nav a[data-tab-id="${link.dataset.agentTab}"]`);
            const samePage = target.origin === current.origin && target.pathname === current.pathname && target.searchParams.get('page') === current.searchParams.get('page');
            setPanel(false, false, false);
            if (!samePage || !tab) return;
            event.preventDefault();
            // Use Oyiso's menu handler: changing only the hash leaves the previous section visible.
            tab.click();
            tab.focus({ preventScroll: true });
            window.scrollTo({ top: 0, behavior: 'instant' });
        });
    });
    toolbarTrigger?.setAttribute('aria-controls', panel.id);
    toolbarTrigger?.setAttribute('aria-expanded', 'false');
    toolbarTrigger?.addEventListener('click', event => {
        event.preventDefault();
        if (!config.enabled) return;
        openedFromToolbar = true;
        if (panelOpen) $('[data-agent-close]').focus({ preventScroll: true });
        else setPanel(true);
    });
    if (launcherSwitcher) {
        launcherSwitcher.setAttribute('role', 'switch');
        launcherSwitcher.setAttribute('aria-label', '显示悬浮球');
        const note = launcherSwitcher.nextElementSibling;
        if (note?.classList.contains('csf--label')) {
            note.id = 'oyiso-agent-launcher-preference-note';
            launcherSwitcher.setAttribute('aria-describedby', note.id);
        }
        window.jQuery(launcherPreference).on('change.oyisoAgent', event => {
            event.stopPropagation();
            if (config.enabled) setLauncherVisible(launcherPreference.value === '1');
            else syncLauncherToggles();
        });
        launcherSwitcher.addEventListener('keydown', event => {
            if (!config.enabled || (event.key !== ' ' && event.key !== 'Enter')) return;
            event.preventDefault();
            launcherSwitcher.click();
        });
    }
    syncLauncherToggles();
    launcherToggles.forEach(toggle => toggle.addEventListener('click', () => setLauncherVisible(!config.showLauncher)));
    window.addEventListener('storage', event => {
        if (event.storageArea === localStorage && (event.key === storageKey + ':launcher' || event.key === null)) {
            setLauncherVisible(event.newValue !== '0', false);
        }
    });
    launcher.addEventListener('click', () => { if (!panelOpen && !launcherWrapper.hidden) setPanel(true); });
    launcher.addEventListener('contextmenu', event => {
        if (panelOpen || launcherWrapper.hidden) return;
        event.preventDefault();
        openLauncherMenu(event.clientX, event.clientY);
    });
    launcher.addEventListener('keydown', event => {
        if (panelOpen || launcherWrapper.hidden || !(event.key === 'ContextMenu' || event.shiftKey && event.key === 'F10')) return;
        event.preventDefault();
        const { left, bottom } = launcher.getBoundingClientRect();
        openLauncherMenu(left, bottom);
    });
    $('[data-agent-launcher-open]', launcherMenu).addEventListener('click', () => setPanel(true));
    $('[data-agent-launcher-hide]', launcherMenu).addEventListener('click', () => {
        setLauncherVisible(false);
        (toolbarMenu || toolbarTrigger)?.focus({ preventScroll: true });
    });
    launcherMenu.addEventListener('keydown', event => {
        if (event.key === 'Escape' || event.key === 'Tab') {
            if (event.key === 'Escape') event.preventDefault();
            closeLauncherMenu(true);
            return;
        }
        const index = launcherActions.indexOf(document.activeElement);
        const last = launcherActions.length - 1;
        const next = { Home: 0, End: last, ArrowDown: index === last ? 0 : index + 1, ArrowUp: index <= 0 ? last : index - 1 }[event.key];
        if (next !== undefined) { event.preventDefault(); launcherActions[next]?.focus({ preventScroll: true }); }
    });
    document.addEventListener('pointerdown', event => { if (!launcherMenu.contains(event.target)) closeLauncherMenu(); });
    historyToggle.addEventListener('click', () => { setSettingsMenu(false, false); setHistory(panelHistory.hidden); });
    $('[data-agent-history-back]').addEventListener('click', () => setHistory(false));
    historyDismiss.addEventListener('click', () => setHistory(false));
    panel.addEventListener('oyiso-agent-history-layout', syncHistory);
    panel.addEventListener('oyiso-agent-geometry-start', () => { if (cancelPanelMotion) finishPanelMotion(); setSettingsMenu(false, false); });
    $('[data-agent-close]').addEventListener('click', () => setPanel(false));
    $('[data-agent-fullscreen-toggle]').addEventListener('click', () => { setSettingsMenu(false, false); setFullscreen(!fullscreen); });
    settingsToggle.addEventListener('click', () => setSettingsMenu(settingsMenu.hidden));
    $('[data-agent-refresh]').addEventListener('click', () => { setSettingsMenu(false, false); rememberDraft(); poll(true); });
    layoutMenu.querySelectorAll('[data-agent-layout-choice]').forEach(button => button.addEventListener('click', () => {
        if (button.disabled) return;
        const choice = button.dataset.agentLayoutChoice;
        if (choice !== 'floating') setSide(choice === 'left');
        setLayout(choice === 'floating');
        setSettingsMenu(false);
    }));
    $('[data-agent-reset]').addEventListener('click', () => {
        setSettingsMenu(false);
        setSide(false);
        panel.dispatchEvent(new Event('oyiso-agent-reset-geometry'));
    });
    document.addEventListener('click', event => { if (!settingsMenu.hidden && !event.target.closest('[data-agent-settings-toggle], [data-agent-settings-menu]')) setSettingsMenu(false, false); });
    window.addEventListener('resize', () => { closeLauncherMenu(); if (!settingsMenu.hidden) setSettingsMenu(false, false); });
    settingsMenu.addEventListener('keydown', event => {
        const buttons = menuItems();
        const index = buttons.indexOf(document.activeElement);
        const next = event.key === 'Home' ? 0 : event.key === 'End' ? buttons.length - 1 : ['ArrowDown', 'ArrowRight'].includes(event.key) ? (index + 1) % buttons.length : ['ArrowUp', 'ArrowLeft'].includes(event.key) ? (index + buttons.length - 1) % buttons.length : -1;
        if (next >= 0) { event.preventDefault(); buttons[next]?.focus(); }
    });
    document.addEventListener('keydown', event => {
        if (!settingsMenu.hidden && (event.key === 'Escape' || event.key === 'Tab')) {
            if (event.key === 'Escape') event.preventDefault();
            setSettingsMenu(false, event.key === 'Escape');
            return;
        }
        if (event.key === 'Escape' && panelOpen && (fullscreen || panel.contains(event.target) || event.target === document.body || event.target === launcher)) {
            event.preventDefault();
            if (!panelHistory.hidden && (!fullscreen || panel.dataset.historyLayout !== 'sidebar')) setHistory(false);
            else if (fullscreen) setFullscreen(false);
            else setPanel(false);
        }
    });
    $('[data-agent-send]').addEventListener('click', send);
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
    modelSelect.addEventListener('change', event => {
        event.stopPropagation();
        store(':model', modelSelect.value);
        if (runId) { modelDrafts.set(runId, modelSelect.value); store(':model:' + runId, modelSelect.value); }
        controls();
    });
    modelSelect.addEventListener('keypress', event => event.stopPropagation());
    document.addEventListener('oyiso-agent-models-updated', event => { populateModels(event.detail); controls(); initialNotice(); });
    document.addEventListener('oyiso-agent-context-models-updated', event => { config.contextModels = event.detail || {}; renderContext(); });
    if (contextMeter) {
        for (const type of ['mouseenter', 'focusin']) contextMeter.addEventListener(type, () => { delete contextMeter.dataset.dismissed; });
        contextMeter.addEventListener('keydown', event => {
            if (event.key !== 'Escape') return;
            event.preventDefault(); event.stopPropagation(); contextMeter.dataset.dismissed = 'true';
        });
    }
    document.addEventListener('oyiso-agent-files-deleted', event => {
        if (!run || !Array.isArray(event.detail)) return;
        for (const entry of run.conversation) for (const file of entry.attachments || []) if (event.detail.includes(file.id)) file.deleted = true;
        render(run);
    });
    document.addEventListener('visibilitychange', () => {
        if (document.hidden || !panelOpen) return;
        api('status').then(state => { if (state.models) { populateModels(state.models); controls(); initialNotice(); } }).catch(() => {});
    });
    chat.addEventListener('click', event => {
        const example = event.target.closest('[data-agent-example]');
        if (example && !prompt.disabled) { prompt.value = example.dataset.agentExample; rememberDraft(); composer?.resize(); prompt.focus(); }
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
        messages.replaceChildren(empty.cloneNode(true));
        messages.setAttribute('aria-busy', 'false');
        progressEvents.replaceChildren(); progressVersions.delete(progress);
        $('[data-agent-changes]').replaceChildren();
        prompt.value = draft;
        composer?.switchTo(0);
        rememberDraft();
        controls(); initialNotice(); prompt.focus();
    }
    $('[data-agent-new]').addEventListener('click', newConversation);

    $('[data-agent-cancel]').addEventListener('click', async () => {
        if (cancelling.has(runId) || !run || !['queued', 'running'].includes(run.status)) return;
        const id = runId;
        cancelling.add(id); controls();
        try { const data = await api(`runs/${id}/cancel`, { method: 'POST', body: '{}' }); if (id === runId) render(data); loadLists(); }
        catch (error) {
            if (error.status === 404 && error.code === 'agent_task_missing') unavailableRun(id);
            else { if (id === runId) showNotice(error.message, true); loadLists(); }
        }
        finally { cancelling.delete(id); controls(); }
    });
    composer = window.oyisoAgentComposer({ panel, prompt, key: storageKey, api, notice: showNotice, createIcon });
    history = window.oyisoAgentHistory({
        api, createIcon, openRun, current: () => runId, unavailable: unavailableRun,
        updated: data => { if (data.id === runId) render(data); },
        canDelete: () => !sending && !changing.size,
        deleting: value => { deleting = value; controls(); },
        removed: ids => {
            ids.forEach(forgetDraft);
            if (ids.includes(runId)) newConversation({ discardCurrent: true });
        },
    });

    function initialNotice() {
        if (!config.supported) showNotice('AI Agent 需要 WordPress 7.0 或以上版本。', true);
        else if (!config.enabled) showNotice('请先在「模型配置」中启用 AI Agent，并配置模型连接。');
        else if (!Object.keys(config.models || {}).length) showNotice('暂无可用模型，请先在「模型配置」中保存提供商密钥并添加模型。');
        else showNotice('');
    }
    if (window.jQuery) {
        window.jQuery(document).on('ajaxSuccess.oyisoAgent', (event, xhr, settings) => {
            const action = typeof settings.data === 'string' ? new URLSearchParams(settings.data).get('action') : settings.data?.action;
            if (action !== 'csf_oyiso_ajax_save') return;
            if (xhr.responseJSON?.success === false) return;
            const errors = xhr.responseJSON?.data?.errors || {};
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
    }
    let preferredModel;
    try { preferredModel = localStorage.getItem(storageKey + ':model'); } catch { /* Storage is optional. */ }
    populateModels(config.models, Object.hasOwn(config.models || {}, preferredModel) ? preferredModel : '');
    controls(); initialNotice(); loadLists();
    try {
        const saved = Number(localStorage.getItem(storageKey));
        if (Number.isSafeInteger(saved) && saved > 0) runId = saved;
        prompt.value = draftFor(runId);
        composer.switchTo(runId);
        setSide(localStorage.getItem(storageKey + ':side') === 'left');
        setLayout(localStorage.getItem(storageKey + ':layout') === 'floating');
        if (localStorage.getItem(storageKey + ':fullscreen') === '1') setFullscreen(true);
        if (localStorage.getItem(storageKey + ':history-open') === '1') setHistory(true, false);
        if (localStorage.getItem(storageKey + ':open') === '1') setPanel(true, false, false);
    } catch { /* Storage is optional. */ }
    syncHistory();
    // Keep the launcher unpainted until its saved geometry and open state are restored.
    launcher.getBoundingClientRect();
    launcherWrapper.removeAttribute('data-agent-initializing');
    launcherWrapper.style.removeProperty('visibility');
})();
