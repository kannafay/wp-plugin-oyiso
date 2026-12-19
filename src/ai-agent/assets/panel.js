(() => {
    'use strict';

    const config = window.oyisoAgent;
    const panel = document.getElementById('oyiso-agent-panel');
    const launcher = document.getElementById('oyiso-agent-launcher');
    const wrapper = document.getElementById('oyiso-agent-launcher-wrap');
    const resizers = Array.from(panel?.querySelectorAll('[data-agent-resize]') || []);
    const heading = panel?.querySelector('[data-agent-drag]');
    const sheetHandle = panel?.querySelector('[data-agent-sheet-handle]');
    const panelHistory = document.getElementById('oyiso-agent-panel-history');
    if (!config || !panel || !launcher || !wrapper || !resizers.length || !heading) return;
    let sheetBackdrop = document.getElementById('oyiso-agent-sheet-backdrop');
    if (!sheetBackdrop) {
        sheetBackdrop = document.createElement('div');
        sheetBackdrop.id = 'oyiso-agent-sheet-backdrop';
        sheetBackdrop.className = 'oyiso-agent-sheet-backdrop';
        sheetBackdrop.setAttribute('data-agent-sheet-backdrop', '');
        sheetBackdrop.setAttribute('aria-hidden', 'true');
        sheetBackdrop.hidden = true;
        panel.parentNode?.insertBefore(sheetBackdrop, panel);
    }

    const key = `oyiso-agent:${config.user}:${new URL(config.url).pathname}`;
    const visibleHeaderWidth = 160;
    const defaultHistoryWidth = 232;
    const clamp = (value, min, max) => Math.min(max, Math.max(min, value));
    const read = suffix => { try { return localStorage.getItem(key + suffix); } catch { return null; } };
    const save = (suffix, value) => { try { localStorage.setItem(key + suffix, value); } catch { /* Storage is optional. */ } };
    config.showLauncher = read(':launcher') !== '0';
    let width = Number(read(':width')) || null;
    if (!Number.isFinite(width) || width < 1) width = null;
    let historyWidth = Number(read(':history-width')) || null;
    if (!Number.isFinite(historyWidth) || historyWidth < 180) historyWidth = null;
    let position = null;
    try {
        const saved = JSON.parse(read(':position'));
        if (saved && Number.isFinite(saved.x) && Number.isFinite(saved.y)) {
            position = { x: clamp(saved.x, 0, 1), y: clamp(saved.y, 0, 1), edge: ['left', 'right', 'top', 'bottom'].includes(saved.edge) ? saved.edge : '' };
        }
    } catch { /* Ignore invalid or unavailable browser storage. */ }
    let windowState = null;
    try {
        const saved = JSON.parse(read(':window'));
        if (saved && ['x', 'y', 'width', 'height'].every(name => Number.isFinite(saved[name])) && saved.width > 0 && saved.height > 0) {
            windowState = { x: saved.anchorX === 'header' ? saved.x : clamp(saved.x, 0, 1), y: clamp(saved.y, 0, 1), width: saved.width, height: saved.height, anchor: saved.anchor === 'header' ? 'header' : 'window', anchorX: saved.anchorX === 'header' ? 'header' : 'window' };
        }
    } catch { /* Ignore invalid or unavailable window geometry. */ }
    let launcherWidth = 120;
    let launcherHeight = 44;
    let gesture = null;
    let suppressClick = false;
    let clickTimer;
    let cancelSheetSnap;
    const sheetOverscroll = 56;
    const sheetMaxLift = 32;

    function viewport() {
        const w = document.documentElement.clientWidth || window.innerWidth;
        const h = window.innerHeight;
        return { w, h, top: clamp(parseFloat(getComputedStyle(document.body).getPropertyValue('--oyiso-agent-bar-height')) || 0, 0, h), gap: window.innerWidth <= 782 ? 12 : 24 };
    }

    const mobileSheet = () => window.innerWidth <= 782;
    const splitAvailable = () => window.innerWidth >= 1024;
    const docked = () => splitAvailable() && !document.body.classList.contains('oyiso-agent-floating');
    const leftDock = () => document.body.classList.contains('oyiso-agent-dock-left');
    const dockEdge = () => leftDock() ? 'e' : 'w';

    function sheetVisibleHeight() {
        const measured = panel.offsetHeight;
        if (measured > sheetOverscroll + 120) return measured - sheetOverscroll;
        return Math.max(240, Math.round(viewport().h - Math.max(64, viewport().h * 0.1)));
    }

    function sheetRubberBand(dy) {
        if (dy >= 0) return dy;
        return -sheetMaxLift * (1 - Math.exp(dy / 110));
    }

    function sheetBackdropOpacity(offset, visibleHeight) {
        if (offset <= 0) return 1;
        const progress = clamp(offset / Math.max(1, visibleHeight), 0, 1);
        return Math.max(0.08, 1 - progress * 0.86);
    }

    function currentTranslateY(element) {
        const transform = getComputedStyle(element).transform;
        if (!transform || transform === 'none') return 0;
        const m3d = transform.match(/^matrix3d\((.+)\)$/);
        if (m3d) return parseFloat(m3d[1].split(',')[13]) || 0;
        const m2d = transform.match(/^matrix\((.+)\)$/);
        if (m2d) return parseFloat(m2d[1].split(',')[5]) || 0;
        return 0;
    }

    function stopSheetSnap() {
        cancelSheetSnap?.();
        cancelSheetSnap = undefined;
        panel.classList.remove('is-sheet-snapping');
        sheetBackdrop.classList.remove('is-sheet-snapping');
    }

    function clearSheetDragStyles() {
        stopSheetSnap();
        panel.classList.remove('is-sheet-dragging');
        sheetBackdrop.classList.remove('is-sheet-dragging');
        panel.style.removeProperty('transform');
        panel.style.removeProperty('--oyiso-agent-sheet-duration');
        sheetBackdrop.style.removeProperty('opacity');
        sheetBackdrop.style.removeProperty('--oyiso-agent-sheet-duration');
    }

    function snapSheetBack() {
        stopSheetSnap();
        panel.classList.remove('is-sheet-dragging');
        sheetBackdrop.classList.remove('is-sheet-dragging');
        const reduced = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
        if (reduced || !panel.hasAttribute('data-agent-sheet')) {
            panel.style.removeProperty('transform');
            sheetBackdrop.style.removeProperty('opacity');
            return;
        }
        panel.classList.add('is-sheet-snapping');
        sheetBackdrop.classList.add('is-sheet-snapping');
        panel.getBoundingClientRect();
        panel.style.removeProperty('transform');
        sheetBackdrop.style.removeProperty('opacity');
        const ended = event => {
            if (event.target === panel && event.propertyName === 'transform') stopSheetSnap();
        };
        panel.addEventListener('transitionend', ended);
        const timeout = setTimeout(stopSheetSnap, 380);
        cancelSheetSnap = () => {
            clearTimeout(timeout);
            panel.removeEventListener('transitionend', ended);
        };
    }

    const minPanelWidth = 420;

    function widthBounds() {
        const { w, gap } = viewport();
        const max = Math.max(1, Math.min(1000, docked() ? w - 640 : w - gap * 2));
        return { min: Math.min(minPanelWidth, max), max, defaultWidth: docked() ? clamp(w * 0.34, 420, 560) : 480 };
    }

    function windowBounds() {
        const { w, h } = viewport();
        const gap = Math.min(5, Math.max(0, (w - 1) / 2), Math.max(0, (h - 1) / 2));
        const maxWidth = Math.max(1, w - gap * 2), maxHeight = Math.max(1, h - gap * 2);
        // Keep the header vertically visible while the body may extend below it.
        const headerHeight = Math.min(maxHeight, heading.offsetHeight || 76);
        return { left: gap, right: w - gap, top: gap, bottom: h - gap, headerBottom: Math.max(gap, h - gap - headerHeight), maxWidth, maxHeight, minWidth: Math.min(minPanelWidth, maxWidth), minHeight: Math.min(360, maxHeight) };
    }

    function horizontalBounds(width, bounds) {
        const visible = Math.min(visibleHeaderWidth, width, bounds.maxWidth);
        return { left: bounds.left + visible - width, right: bounds.right - visible };
    }

    function horizontalResizeBounds(rect, bounds) {
        const visible = Math.min(visibleHeaderWidth, bounds.minWidth);
        return {
            w: { min: Math.max(bounds.minWidth, rect.x + rect.width - bounds.right + visible), max: Math.min(bounds.maxWidth, rect.x + rect.width - Math.min(bounds.left, rect.x)) },
            e: { min: Math.max(bounds.minWidth, bounds.left + visible - rect.x), max: Math.min(bounds.maxWidth, Math.max(bounds.right, rect.x + rect.width) - rect.x) },
        };
    }

    function historyBounds() {
        const panelWidth = panel.offsetWidth || parseFloat(document.body.style.getPropertyValue('--oyiso-agent-panel-width')) || 480;
        const sidebar = panel.dataset.historyLayout === 'sidebar';
        const max = Math.max(180, Math.min(480, Math.round(panelWidth - (sidebar ? 260 : 48))));
        return { min: 180, max, defaultWidth: defaultHistoryWidth };
    }

    function applyHistoryWidth() {
        const bounds = historyBounds();
        const current = clamp(Math.round(historyWidth ?? bounds.defaultWidth), bounds.min, bounds.max);
        if (historyWidth !== null) {
            panel.style.setProperty('--oyiso-agent-history-custom-width', `${Math.round(historyWidth)}px`);
        } else {
            panel.style.removeProperty('--oyiso-agent-history-custom-width');
        }
        const handle = panelHistory?.querySelector('[data-agent-history-resize]');
        if (handle) {
            handle.setAttribute('aria-valuemin', String(bounds.min));
            handle.setAttribute('aria-valuemax', String(bounds.max));
            handle.setAttribute('aria-valuenow', String(current));
            handle.setAttribute('aria-valuetext', `${current} 像素`);
        }
    }

    function applyGeometry() {
        const sheet = mobileSheet();
        const expanded = panel.getAttribute('aria-hidden') === 'false';
        const fullscreen = !sheet && panel.hasAttribute('data-agent-fullscreen');
        document.body.classList.toggle('oyiso-agent-fullscreen-open', fullscreen && expanded);
        const view = viewport();
        panel.toggleAttribute('data-agent-sheet', sheet);
        document.body.classList.toggle('oyiso-agent-sheet-mode', sheet);
        document.body.classList.toggle('oyiso-agent-sheet-open', sheet && expanded);
        if (sheet) {
            if (!document.body.classList.contains('oyiso-agent-transitioning')) {
                sheetBackdrop.hidden = !expanded;
            }
            document.body.style.setProperty('--oyiso-agent-panel-width', `${view.w}px`);
            if (document.body.classList.contains('oyiso-agent-frontend')) {
                document.body.style.removeProperty('--oyiso-agent-page-width');
            }
            panel.removeAttribute('data-agent-window');
            panel.toggleAttribute('data-agent-split-available', false);
            delete panel.dataset.agentDock;
            heading.tabIndex = -1;
            heading.removeAttribute('aria-label');
            for (const property of ['left', 'top', 'width', 'height', 'right', 'bottom']) panel.style.removeProperty(property);
            for (const handle of resizers) {
                if (handle.dataset.agentResize.length === 1) handle.tabIndex = -1;
            }
            if (panel.dataset.historyLayout !== 'overlay') {
                panel.dataset.historyLayout = 'overlay';
                panel.dispatchEvent(new Event('oyiso-agent-history-layout'));
            }
            applyHistoryWidth();
            const height = sheetVisibleHeight();
            return { width: view.w, height, x: 0, y: Math.max(0, view.h - height) };
        }
        clearSheetDragStyles();
        sheetBackdrop.hidden = true;
        const floating = !docked();
        let bounds = floating ? windowBounds() : widthBounds();
        const value = fullscreen ? view.w : Math.round(floating ? clamp(windowState?.width ?? width ?? 480, bounds.minWidth, bounds.maxWidth) : clamp(width ?? bounds.defaultWidth, bounds.min, bounds.max));
        if (floating) {
            panel.style.width = `${value}px`;
            bounds = windowBounds();
        }
        const height = fullscreen ? view.h : floating ? Math.round(clamp(windowState?.height ?? 720, bounds.minHeight, bounds.maxHeight)) : view.h;
        const top = windowState?.anchor === 'header' ? bounds.top + windowState.y * (bounds.headerBottom - bounds.top) : windowState ? windowState.y * (view.h - height) : bounds.bottom - height;
        const horizontal = floating ? horizontalBounds(value, bounds) : null;
        const left = floating ? windowState?.anchorX === 'header' ? bounds.left + windowState.x * Math.max(1, bounds.maxWidth - value) : clamp(Math.round((windowState?.x ?? 1) * (view.w - value)), bounds.left, bounds.right - value) : 0;
        const rect = { width: value, height, x: fullscreen ? 0 : floating ? clamp(Math.round(left), horizontal.left, horizontal.right) : leftDock() ? 0 : view.w - value, y: floating && !fullscreen ? clamp(Math.round(top), bounds.top, bounds.headerBottom) : 0 };
        document.body.style.setProperty('--oyiso-agent-panel-width', `${value}px`);
        if (document.body.classList.contains('oyiso-agent-frontend')) {
            if (!floating && !fullscreen && document.body.classList.contains('oyiso-agent-open')) document.body.style.setProperty('--oyiso-agent-page-width', `${Math.max(0, view.w - value)}px`);
            else document.body.style.removeProperty('--oyiso-agent-page-width');
        }
        panel.toggleAttribute('data-agent-window', floating);
        panel.toggleAttribute('data-agent-split-available', splitAvailable());
        if (floating) delete panel.dataset.agentDock;
        else panel.dataset.agentDock = leftDock() ? 'left' : 'right';
        heading.tabIndex = floating && !fullscreen ? 0 : -1;
        if (floating) {
            if (fullscreen) heading.removeAttribute('aria-label');
            else heading.setAttribute('aria-label', '移动助手窗口，也可使用方向键');
            Object.assign(panel.style, { left: `${rect.x}px`, top: `${rect.y}px`, width: `${rect.width}px`, height: `${rect.height}px`, right: 'auto', bottom: 'auto' });
        } else {
            heading.removeAttribute('aria-label');
            for (const property of ['left', 'top', 'width', 'height', 'right', 'bottom']) panel.style.removeProperty(property);
        }
        const horizontalResize = floating ? horizontalResizeBounds(rect, bounds) : null;
        for (const handle of resizers) {
            const edge = handle.dataset.agentResize;
            if (edge.length !== 1) continue;
            handle.tabIndex = fullscreen ? -1 : 0;
            const horizontal = edge === 'w' || edge === 'e';
            const max = !floating ? (horizontal ? bounds.max : height) : horizontal ? horizontalResize[edge].max : edge === 'n' ? Math.min(bounds.maxHeight, rect.y + height - bounds.top) : bounds.maxHeight;
            handle.setAttribute('aria-valuemin', String(floating ? (horizontal ? horizontalResize[edge].min : edge === 'n' ? Math.max(bounds.minHeight, rect.y + height - bounds.headerBottom) : bounds.minHeight) : (horizontal ? bounds.min : height)));
            handle.setAttribute('aria-valuemax', String(max));
            handle.setAttribute('aria-valuenow', String(horizontal ? value : height));
            handle.setAttribute('aria-valuetext', `${horizontal ? value : height} 像素`);
        }
        const historyLayout = value >= 720 ? 'sidebar' : 'overlay';
        if (panel.dataset.historyLayout !== historyLayout) {
            panel.dataset.historyLayout = historyLayout;
            panel.dispatchEvent(new Event('oyiso-agent-history-layout'));
        }
        applyHistoryWidth();
        return rect;
    }

    function updateWindowState(rect, bounds) {
        const roomX = Math.max(1, bounds.maxWidth - rect.width);
        const roomY = bounds.headerBottom - bounds.top;
        windowState = { width: rect.width, height: rect.height, x: (rect.x - bounds.left) / roomX, y: roomY > 0 ? clamp((rect.y - bounds.top) / roomY, 0, 1) : 0, anchor: 'header', anchorX: 'header' };
    }

    function setWindowRect(rect) {
        updateWindowState(rect, windowBounds());
        applyGeometry();
    }

    function moveWindow(rect, dx, dy, cachedBounds = null, cachedHorizontal = null) {
        const bounds = cachedBounds || windowBounds();
        const horizontal = cachedHorizontal || horizontalBounds(rect.width, bounds);
        const nextX = Math.round(clamp(rect.x + dx, horizontal.left, horizontal.right));
        const nextY = Math.round(clamp(rect.y + dy, bounds.top, bounds.headerBottom));
        if (cachedBounds) {
            updateWindowState({ ...rect, x: nextX, y: nextY }, bounds);
            panel.style.left = `${nextX}px`;
            panel.style.top = `${nextY}px`;
            return;
        }
        setWindowRect({ ...rect, x: nextX, y: nextY });
    }

    function resizeWindow(rect, edge, dx, dy, cachedBounds = null, cachedHorizontal = null) {
        const bounds = cachedBounds || windowBounds();
        const horizontal = cachedHorizontal || horizontalResizeBounds(rect, bounds);
        const next = { ...rect };
        if (edge.includes('w')) { next.width = Math.round(clamp(rect.width - dx, horizontal.w.min, horizontal.w.max)); next.x = Math.round(rect.x + rect.width - next.width); }
        if (edge.includes('e')) next.width = Math.round(clamp(rect.width + dx, horizontal.e.min, horizontal.e.max));
        if (edge.includes('n')) { next.y = Math.round(clamp(rect.y + dy, Math.max(bounds.top, rect.y + rect.height - bounds.maxHeight), Math.min(bounds.headerBottom, rect.y + rect.height - bounds.minHeight))); next.height = Math.round(rect.y + rect.height - next.y); }
        if (edge.includes('s')) next.height = Math.round(clamp(rect.height + dy, bounds.minHeight, bounds.maxHeight));
        if (cachedBounds) {
            updateWindowState(next, bounds);
            panel.style.left = `${next.x}px`;
            panel.style.top = `${next.y}px`;
            panel.style.width = `${next.width}px`;
            panel.style.height = `${next.height}px`;
            const historyLayout = next.width >= 720 ? 'sidebar' : 'overlay';
            if (panel.dataset.historyLayout !== historyLayout) {
                panel.dataset.historyLayout = historyLayout;
                panel.dispatchEvent(new Event('oyiso-agent-history-layout'));
            }
            return;
        }
        setWindowRect(next);
    }

    function launcherBounds() {
        if (launcher.offsetWidth) launcherWidth = launcher.offsetWidth;
        if (launcher.offsetHeight) launcherHeight = launcher.offsetHeight;
        const { w, h, top, gap } = viewport();
        return { maxX: Math.max(0, w - launcherWidth), minY: Math.min(top, Math.max(0, h - launcherHeight)), maxY: Math.max(0, h - launcherHeight), gap };
    }

    function syncLauncherCorner(x, y) {
        const { w, h } = viewport();
        const inBottomRight = (x + launcherWidth) > Math.max(0, w - 364)
            && (y + launcherHeight) > Math.max(0, h - 84);
        if (inBottomRight) wrapper.dataset.agentCorner = 'bottom-right';
        else delete wrapper.dataset.agentCorner;
    }

    function placeLauncher() {
        const { maxX, minY, maxY, gap } = launcherBounds();
        let x = position ? position.x * maxX : Math.max(0, maxX - gap);
        let y = position ? minY + position.y * (maxY - minY) : Math.max(minY, maxY - gap);
        if (position?.edge === 'left') x = 0;
        if (position?.edge === 'right') x = maxX;
        if (position?.edge === 'top') y = minY;
        if (position?.edge === 'bottom') y = maxY;
        wrapper.style.left = `${Math.round(x)}px`;
        wrapper.style.top = `${Math.round(y)}px`;
        if (position?.edge) wrapper.dataset.agentEdge = position.edge;
        else delete wrapper.dataset.agentEdge;
        syncLauncherCorner(x, y);
        return { x, y };
    }

    function moveLauncher(x, y, snap = null, cachedBounds = null) {
        const { maxX, minY, maxY } = cachedBounds || launcherBounds();
        x = clamp(x, 0, maxX);
        y = clamp(y, minY, maxY);
        let edge = '';
        if (snap !== null) {
            const nearest = [['left', x], ['right', maxX - x], ['top', y - minY], ['bottom', maxY - y]].sort((a, b) => a[1] - b[1])[0];
            if (nearest[1] <= snap) edge = nearest[0];
        }
        position = { x: maxX ? x / maxX : 0, y: maxY > minY ? (y - minY) / (maxY - minY) : 0, edge };
        if (cachedBounds && snap === null) {
            wrapper.style.left = `${Math.round(x)}px`;
            wrapper.style.top = `${Math.round(y)}px`;
            delete wrapper.dataset.agentEdge;
            syncLauncherCorner(x, y);
            return;
        }
        placeLauncher();
    }

    function start(event, type, edge = '') {
        if (!config.enabled || gesture || event.button !== 0 || event.isPrimary === false) return;
        if (type === 'sheet') {
            if (!mobileSheet() || panel.getAttribute('aria-hidden') !== 'false') return;
        } else {
            if (mobileSheet() && type !== 'launcher' && type !== 'history') return;
            if ((type === 'window' && docked()) || (type === 'resize' && docked() && edge !== dockEdge())) return;
            if (type !== 'launcher' && type !== 'history' && panel.hasAttribute('data-agent-fullscreen')) return;
            if (type === 'launcher' && panel.getAttribute('aria-hidden') === 'false') return;
        }
        if (type === 'sheet') stopSheetSnap();
        panel.dispatchEvent(new Event('oyiso-agent-geometry-start'));
        clearTimeout(clickTimer);
        suppressClick = false;
        if (event.pointerType === 'touch') wrapper.classList.remove('is-hovered');
        const point = placeLauncher();
        const bounds = historyBounds();
        const currentHistoryWidth = clamp(Math.round(panelHistory?.offsetWidth || historyWidth || bounds.defaultWidth), bounds.min, bounds.max);
        const now = Number.isFinite(event.timeStamp) && event.timeStamp > 0 ? event.timeStamp : performance.now();
        const baseOffset = type === 'sheet' ? currentTranslateY(panel) : 0;
        const visibleSheetHeight = type === 'sheet' ? sheetVisibleHeight() : 0;
        const rect = type === 'sheet' ? null : applyGeometry();
        const isFloating = !docked();
        const cachedWindowBounds = (type === 'window' || (type === 'resize' && isFloating)) ? windowBounds() : null;
        const cachedHorizontal = type === 'window' && rect && cachedWindowBounds
            ? horizontalBounds(rect.width, cachedWindowBounds)
            : type === 'resize' && isFloating && rect && cachedWindowBounds
                ? horizontalResizeBounds(rect, cachedWindowBounds)
                : null;
        const cachedLauncherBounds = type === 'launcher' ? launcherBounds() : null;
        gesture = {
            type,
            edge,
            floating: isFloating,
            id: event.pointerId,
            target: event.currentTarget,
            startX: event.clientX,
            startY: event.clientY,
            lastY: event.clientY,
            lastTime: now,
            velocityY: 0,
            baseOffset,
            offset: baseOffset,
            sheetHeight: visibleSheetHeight,
            x: point.x,
            y: point.y,
            rect,
            windowBounds: cachedWindowBounds,
            horizontalBounds: cachedHorizontal,
            launcherBounds: cachedLauncherBounds,
            oldWidth: width,
            oldPosition: position,
            oldWindow: windowState,
            oldHistoryWidth: historyWidth,
            startHistoryWidth: currentHistoryWidth,
            moved: false,
        };
        try { event.currentTarget.setPointerCapture?.(event.pointerId); } catch { /* Document listeners also handle browsers without pointer capture. */ }
        if (type === 'resize' || type === 'history') {
            event.preventDefault();
            document.body.classList.add('oyiso-agent-resizing');
            if (type === 'history') panel.classList.add('is-resizing-history');
            document.body.style.setProperty('--oyiso-agent-resize-cursor', type === 'history' || ['w', 'e'].includes(edge) ? 'ew-resize' : ['n', 's'].includes(edge) ? 'ns-resize' : ['nw', 'se'].includes(edge) ? 'nwse-resize' : 'nesw-resize');
        }
    }

    function finish(event, cancelled = false) {
        if (!gesture || (event && event.pointerId !== gesture.id)) return;
        const active = gesture;
        gesture = null;
        document.body.classList.remove('oyiso-agent-resizing', 'oyiso-agent-dragging');
        panel.classList.remove('is-resizing-history');
        document.body.style.removeProperty('--oyiso-agent-resize-cursor');
        wrapper.classList.remove('is-dragging');
        if (active.type === 'sheet') {
            if (active.target.hasPointerCapture?.(active.id)) active.target.releasePointerCapture(active.id);
            if (!active.moved) {
                panel.classList.remove('is-sheet-dragging');
                sheetBackdrop.classList.remove('is-sheet-dragging');
                if (Math.abs(active.baseOffset) > 0.5) snapSheetBack();
                return;
            }
            if (cancelled) {
                snapSheetBack();
                return;
            }
            const now = event && Number.isFinite(event.timeStamp) && event.timeStamp > 0 ? event.timeStamp : performance.now();
            const velocity = now - active.lastTime > 100 ? 0 : active.velocityY;
            const threshold = Math.min(130, active.sheetHeight * 0.28);
            const shouldDismiss = active.offset > 0 && (active.offset >= threshold || (active.offset >= 28 && velocity > 0.45));
            if (shouldDismiss) {
                panel.classList.remove('is-sheet-dragging');
                sheetBackdrop.classList.remove('is-sheet-dragging');
                const remaining = Math.max(0, active.sheetHeight - active.offset);
                const ratio = active.sheetHeight > 0 ? remaining / active.sheetHeight : 1;
                const speed = Math.max(0.65, velocity);
                const duration = clamp(Math.round(Math.min(remaining / speed, ratio * 280)), 160, 280);
                panel.style.setProperty('--oyiso-agent-sheet-duration', `${duration}ms`);
                sheetBackdrop.style.setProperty('--oyiso-agent-sheet-duration', `${duration}ms`);
                panel.dispatchEvent(new CustomEvent('oyiso-agent-sheet-dismiss', { detail: { duration, fromDrag: true } }));
            } else {
                snapSheetBack();
            }
            return;
        }
        if (cancelled) {
            width = active.oldWidth;
            position = active.oldPosition;
            windowState = active.oldWindow;
            historyWidth = active.oldHistoryWidth;
            applyGeometry();
            placeLauncher();
        } else if (active.moved) {
            if (active.type === 'launcher') {
                const point = placeLauncher();
                moveLauncher(point.x, point.y, 5);
                save(':position', JSON.stringify(position));
                suppressClick = true;
                clickTimer = setTimeout(() => { suppressClick = false; }, 0);
            } else if (active.type === 'history') {
                save(':history-width', String(Math.round(historyWidth)));
            } else if (active.type === 'window' || active.floating) {
                applyGeometry();
                save(':window', JSON.stringify(windowState));
            } else {
                save(':width', String(width));
            }
        }
        if (active.target.hasPointerCapture?.(active.id)) active.target.releasePointerCapture(active.id);
        if (active.type !== 'history' && (active.moved || cancelled)) panel.dispatchEvent(new Event('oyiso-agent-layout-sync'));
    }

    document.addEventListener('pointermove', event => {
        if (!gesture || event.pointerId !== gesture.id) return;
        const dx = event.clientX - gesture.startX;
        const dy = event.clientY - gesture.startY;
        const threshold = gesture.type === 'window' ? 2 : gesture.type === 'sheet' ? 4 : 5;
        if (!gesture.moved && (gesture.type === 'sheet' ? Math.abs(dy) < threshold : Math.hypot(dx, dy) < threshold)) return;
        gesture.moved = true;
        event.preventDefault();
        if (gesture.type === 'sheet') {
            const now = Number.isFinite(event.timeStamp) && event.timeStamp > 0 ? event.timeStamp : performance.now();
            const dt = now - gesture.lastTime;
            if (dt >= 4) {
                const instant = (event.clientY - gesture.lastY) / dt;
                gesture.velocityY = gesture.velocityY * 0.35 + instant * 0.65;
                gesture.lastY = event.clientY;
                gesture.lastTime = now;
            }
            gesture.offset = sheetRubberBand(dy + gesture.baseOffset);
            panel.classList.add('is-sheet-dragging');
            sheetBackdrop.classList.add('is-sheet-dragging');
            document.body.classList.add('oyiso-agent-dragging');
            panel.style.transform = `translate3d(0, ${gesture.offset.toFixed(1)}px, 0)`;
            sheetBackdrop.style.opacity = String(sheetBackdropOpacity(gesture.offset, gesture.sheetHeight));
            return;
        }
        if (gesture.type === 'launcher') {
            wrapper.classList.add('is-dragging');
            document.body.classList.add('oyiso-agent-dragging');
            moveLauncher(gesture.x + dx, gesture.y + dy, null, gesture.launcherBounds);
        } else if (gesture.type === 'history') {
            const bounds = historyBounds();
            historyWidth = clamp(Math.round(gesture.startHistoryWidth + dx), bounds.min, bounds.max);
            applyHistoryWidth();
        } else if (gesture.type === 'window') {
            document.body.classList.add('oyiso-agent-dragging');
            moveWindow(gesture.rect, dx, dy, gesture.windowBounds, gesture.horizontalBounds);
        } else if (gesture.floating) {
            resizeWindow(gesture.rect, gesture.edge, dx, dy, gesture.windowBounds, gesture.horizontalBounds);
        } else {
            const bounds = widthBounds();
            width = clamp(gesture.rect.width + (gesture.edge === 'e' ? dx : -dx), bounds.min, bounds.max);
            applyGeometry();
        }
    });
    document.addEventListener('pointerup', event => finish(event));
    document.addEventListener('pointercancel', event => finish(event, true));
    const pointerTargets = [
        [launcher, 'launcher'],
        ...resizers.map(handle => [handle, 'resize']),
        [heading, 'window'],
        ...(sheetHandle ? [[sheetHandle, 'sheet']] : []),
    ];
    for (const [element, type] of pointerTargets) {
        element.addEventListener('pointerdown', event => {
            if (type === 'window' && event.target.closest('button, a, input, textarea, select, [contenteditable], [data-agent-settings-menu]')) return;
            const resolvedType = type === 'window' && mobileSheet() ? 'sheet' : type;
            start(event, resolvedType, element.dataset.agentResize || '');
        });
        element.addEventListener('lostpointercapture', event => finish(event, true));
    }
    launcher.addEventListener('click', event => {
        if (!suppressClick) return;
        suppressClick = false;
        event.preventDefault();
        event.stopImmediatePropagation();
    }, true);
    launcher.addEventListener('pointerenter', event => wrapper.classList.toggle('is-hovered', event.pointerType !== 'touch'));
    launcher.addEventListener('pointerleave', () => wrapper.classList.remove('is-hovered'));
    launcher.addEventListener('keydown', event => {
        const delta = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[event.key];
        if (!delta || event.ctrlKey || event.metaKey || event.altKey) return;
        event.preventDefault();
        const step = event.shiftKey ? 40 : 10;
        const point = placeLauncher();
        moveLauncher(point.x + delta[0] * step, point.y + delta[1] * step, 0);
        save(':position', JSON.stringify(position));
    });
    resizers.forEach(handle => handle.addEventListener('keydown', event => {
        if (mobileSheet() || panel.hasAttribute('data-agent-fullscreen')) return;
        const edge = handle.dataset.agentResize;
        const horizontal = edge === 'w' || edge === 'e';
        const arrows = horizontal ? ['ArrowLeft', 'ArrowRight'] : ['ArrowUp', 'ArrowDown'];
        if (edge.length !== 1 || ![...arrows, 'Home', 'End'].includes(event.key) || event.ctrlKey || event.metaKey || event.altKey) return;
        event.preventDefault();
        event.stopPropagation();
        panel.dispatchEvent(new Event('oyiso-agent-geometry-start'));
        const bounds = widthBounds();
        const step = event.shiftKey ? 40 : 20;
        const rect = applyGeometry();
        if (docked()) {
            if (edge !== dockEdge()) return;
            const delta = (event.key === 'ArrowLeft' ? -step : step) * (edge === 'e' ? 1 : -1);
            width = event.key === 'Home' ? bounds.min : event.key === 'End' ? bounds.max : clamp(rect.width + delta, bounds.min, bounds.max);
            applyGeometry();
            save(':width', String(width));
        } else {
            const target = event.key === 'Home' ? Number(handle.getAttribute('aria-valuemin')) : event.key === 'End' ? Number(handle.getAttribute('aria-valuemax')) : null;
            const delta = target === null ? (event.key === arrows[0] ? -step : step) : (target - (horizontal ? rect.width : rect.height)) * (edge === 'w' || edge === 'n' ? -1 : 1);
            resizeWindow(rect, edge, horizontal ? delta : 0, horizontal ? 0 : delta);
            save(':window', JSON.stringify(windowState));
        }
        panel.dispatchEvent(new Event('oyiso-agent-layout-sync'));
    }));
    heading.addEventListener('keydown', event => {
        const delta = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[event.key];
        if (!delta || event.target !== heading || mobileSheet() || docked() || panel.hasAttribute('data-agent-fullscreen') || event.ctrlKey || event.metaKey || event.altKey) return;
        event.preventDefault();
        panel.dispatchEvent(new Event('oyiso-agent-geometry-start'));
        const step = event.shiftKey ? 40 : 10;
        moveWindow(applyGeometry(), delta[0] * step, delta[1] * step);
        save(':window', JSON.stringify(windowState));
        panel.dispatchEvent(new Event('oyiso-agent-layout-sync'));
    });
    document.addEventListener('keydown', event => {
        if (event.key !== 'Escape' || !gesture) return;
        event.preventDefault();
        event.stopImmediatePropagation();
        finish(null, true);
    }, true);
    window.addEventListener('blur', () => finish(null, true));
    function sync() {
        if (gesture) finish(null, true);
        const expanded = panel.getAttribute('aria-hidden') === 'false';
        const enabled = config.enabled && config.showLauncher;
        wrapper.hidden = !enabled || (expanded && !document.body.classList.contains('oyiso-agent-transitioning'));
        wrapper.toggleAttribute('inert', !enabled || expanded);
        wrapper.setAttribute('aria-hidden', String(!enabled || expanded));
        if (wrapper.hidden) wrapper.classList.remove('is-hovered');
        applyGeometry();
        placeLauncher();
    }
    window.addEventListener('resize', sync);
    panel.addEventListener('oyiso-agent-launcher-visibility', sync);
    panel.addEventListener('oyiso-agent-layout-sync', sync);
    if (window.ResizeObserver) new ResizeObserver(() => { if (!gesture && !panel.hidden) applyGeometry(); }).observe(heading);
    if (panelHistory) {
        panelHistory.addEventListener('pointerdown', event => {
            const handle = event.target.closest('[data-agent-history-resize]');
            if (!handle) return;
            start({
                button: event.button,
                isPrimary: event.isPrimary,
                pointerId: event.pointerId,
                pointerType: event.pointerType,
                clientX: event.clientX,
                clientY: event.clientY,
                currentTarget: handle,
                preventDefault: () => event.preventDefault(),
            }, 'history', 'e');
        });
        panelHistory.addEventListener('lostpointercapture', event => finish(event, true));
        panelHistory.addEventListener('keydown', event => {
            const handle = event.target.closest('[data-agent-history-resize]');
            if (!handle || !['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key) || event.ctrlKey || event.metaKey || event.altKey) return;
            event.preventDefault();
            event.stopPropagation();
            const bounds = historyBounds();
            const step = event.shiftKey ? 40 : 20;
            const current = clamp(Math.round(panelHistory.offsetWidth || historyWidth || bounds.defaultWidth), bounds.min, bounds.max);
            historyWidth = event.key === 'Home'
                ? bounds.min
                : event.key === 'End'
                    ? bounds.max
                    : clamp(current + (event.key === 'ArrowRight' ? step : -step), bounds.min, bounds.max);
            applyHistoryWidth();
            save(':history-width', String(historyWidth));
        });
    }
    panel.addEventListener('oyiso-agent-reset-geometry', () => {
        if (gesture) finish(null, true);
        width = null;
        windowState = null;
        historyWidth = null;
        try { localStorage.removeItem(key + ':width'); localStorage.removeItem(key + ':window'); localStorage.removeItem(key + ':history-width'); } catch { /* Storage is optional. */ }
        panel.dispatchEvent(new Event('oyiso-agent-layout-sync'));
    });
    sync();
})();
