import { createRoot, flushSync } from '@wordpress/element';
import { Eye, ListChecks, RefreshCw, Square, Trash2, X } from 'lucide-react';
import { AgentCheckbox, AgentTooltip, AgentTooltipProvider, IconButton } from './panel-layout';
import { SettingsEmptyState } from '../../admin/ui/empty-state';
import { SettingsTooltip, SettingsTooltipProvider } from '../../admin/ui/form-controls';
import { OverlayScrollBox } from '../../admin/ui/scrollbar';

const STATUSES = {
    queued: '等待执行',
    running: '执行中',
    waiting: '等待确认',
    awaiting_input: '等待补充',
    blocked: '无法继续',
    completed: '已完成',
    failed: '执行失败',
    cancelled: '已取消',
};

function statusTone(status) {
    if (status === 'completed') return 'success';
    if (status === 'failed' || status === 'blocked') return 'danger';
    if (status === 'waiting' || status === 'awaiting_input') return 'warning';
    if (status === 'running' || status === 'queued') return 'default';
    return 'neutral';
}

function syncUpdate(fn) {
    try {
        flushSync(fn);
    } catch {
        fn();
    }
}

function HistoryRow({ item, inline, selecting, selected, current, busy, cancelling, callbacks }) {
    const status = STATUSES[item.status] || item.status;
    const Row = inline ? 'li' : 'tr';
    const pick = (
        <AgentCheckbox
            data-agent-history-pick={item.id}
            aria-label={`选择对话：${item.title}`}
            checked={selected.has(item.id)}
            disabled={busy || (inline && !selecting)}
            tabIndex={inline && !selecting ? -1 : undefined}
            onCheckedChange={checked => callbacks.pick(item.id, checked)}
        />
    );
    const openButton = (
        <button
            type="button"
            className={inline ? 'oyiso-agent-history-open' : 'button button-small'}
            data-agent-run={item.id}
            aria-current={item.id === current ? 'true' : undefined}
            onClick={() => callbacks.open(item.id)}
        >
            {inline ? (
                <>
                    <span className="oyiso-agent-history-title" data-tooltip-ellipsis="">{item.title}</span>
                    {item.status !== 'completed' ? (
                        <span className="oyiso-agent-history-badge" data-status={item.status}>{status}</span>
                    ) : (
                        <span className="screen-reader-text">{status}</span>
                    )}
                </>
            ) : (
                <>
                    <Eye size={12.5} strokeWidth={1.8} aria-hidden="true" />
                    查看对话
                </>
            )}
        </button>
    );
    const open = inline ? (
        <AgentTooltip content={`${item.title}\n${status} · ${item.updated}`} side="right">
            {openButton}
        </AgentTooltip>
    ) : openButton;

    if (inline) {
        const inlineTools = (
            <div className="oyiso-agent-history-row-actions">
                {['queued', 'running', 'waiting'].includes(item.status) ? (
                    <AgentTooltip content="取消任务" side="top" disabled={cancelling.has(item.id)}>
                        <button
                            type="button"
                            className="oyiso-agent-icon-button"
                            aria-label="取消任务"
                            disabled={cancelling.has(item.id)}
                            onClick={() => callbacks.cancel(item.id)}
                        >
                            <Square aria-hidden="true" />
                        </button>
                    </AgentTooltip>
                ) : null}
                <AgentTooltip content="删除对话" side="top">
                    <button
                        type="button"
                        className="oyiso-agent-icon-button"
                        aria-label={`删除对话：${item.title}`}
                        data-agent-history-remove={item.id}
                        onClick={event => callbacks.remove(item.id, event.currentTarget)}
                    >
                        <Trash2 aria-hidden="true" />
                    </button>
                </AgentTooltip>
            </div>
        );
        return (
            <Row className="oyiso-agent-history-item">
                <span
                    className="oyiso-agent-history-pick-slot"
                    data-open={selecting ? '' : undefined}
                    aria-hidden={!selecting || undefined}
                >
                    {pick}
                </span>
                {open}
                {inlineTools}
            </Row>
        );
    }

    const canCancel = ['queued', 'running', 'waiting'].includes(item.status);
    return (
        <Row>
            <td className="check-column" data-agent-history-select-column="">{pick}</td>
            <td className="oyiso-agent-history-title-cell">{item.title}</td>
            <td>
                <span className="oyiso-badge" data-tone={statusTone(item.status)}>
                    <span className="oyiso-badge-dot" aria-hidden="true" />
                    {status}
                </span>
            </td>
            <td>{item.updated}</td>
            <td>
                <div className="oyiso-table-actions oyiso-agent-table-actions">
                    {open}
                    {canCancel ? (
                        <SettingsTooltip content="取消任务">
                            <button
                                type="button"
                                className="oyiso-table-icon-btn oyiso-agent-table-icon-btn is-danger"
                                aria-label="取消任务"
                                disabled={cancelling.has(item.id)}
                                onClick={() => callbacks.cancel(item.id)}
                            >
                                <Square size={12.5} strokeWidth={1.9} aria-hidden="true" />
                            </button>
                        </SettingsTooltip>
                    ) : null}
                    <SettingsTooltip content="删除对话">
                        <button
                            type="button"
                            className="oyiso-table-icon-btn oyiso-agent-table-icon-btn is-danger"
                            aria-label={`删除对话：${item.title}`}
                            data-agent-history-remove={item.id}
                            onClick={event => callbacks.remove(item.id, event.currentTarget)}
                        >
                            <Trash2 size={13.5} strokeWidth={1.8} aria-hidden="true" />
                        </button>
                    </SettingsTooltip>
                </div>
            </td>
        </Row>
    );
}

function HistoryRows({ items, inline, loaded, loading, selecting, selected, current, busy, cancelling, callbacks }) {
    if (items.length) {
        return items.map(item => (
            <HistoryRow
                key={item.id}
                item={item}
                inline={inline}
                selecting={selecting}
                selected={selected}
                current={current}
                busy={busy}
                cancelling={cancelling}
                callbacks={callbacks}
            />
        ));
    }
    if (!loaded || loading) return null;
    return inline
        ? (
            <li className="oyiso-agent-history-empty">
                <SettingsEmptyState illustration="conversations" title="暂无对话记录" compact />
            </li>
        )
        : (
            <tr>
                <td colSpan={5} className="oyiso-table-empty-cell oyiso-agent-history-empty">
                    <SettingsEmptyState illustration="conversations" title="暂无对话记录" />
                </td>
            </tr>
        );
}

function HistorySelectionBar({ selecting, selectedCount, allChecked, indeterminate, disabledAll, deleteDisabled, onToggleAll, onDelete }) {
    return (
        <div
            className="oyiso-agent-history-selection-wrap"
            data-agent-history-selection
            hidden={!selecting}
            aria-hidden={!selecting || undefined}
        >
            <div className="oyiso-agent-history-selection-track">
                <div className="oyiso-agent-history-selection">
                    <label>
                        <AgentCheckbox
                            data-agent-history-all
                            checked={allChecked}
                            indeterminate={indeterminate}
                            disabled={disabledAll || !selecting}
                            tabIndex={!selecting ? -1 : undefined}
                            onCheckedChange={checked => onToggleAll(checked)}
                        />
                        <span>全选</span>
                    </label>
                    <span data-agent-history-count>{`已选 ${selectedCount}`}</span>
                    <button
                        type="button"
                        className="button button-small"
                        data-agent-history-delete
                        disabled={deleteDisabled || !selecting}
                        tabIndex={!selecting ? -1 : undefined}
                        onClick={event => onDelete(event.currentTarget)}
                    >
                        删除
                    </button>
                </div>
            </div>
        </div>
    );
}

export function HistoryView({ inline, state, callbacks, onClose }) {
    const { items, page, pages, selecting, selected, loading, loadingMore, loaded, notice, current, busy, cancelling } = state;
    const selectedOnPage = items.filter(item => selected.has(item.id)).length;
    const allChecked = !!items.length && selectedOnPage === items.length;
    const indeterminate = selectedOnPage > 0 && selectedOnPage < items.length;
    const manageLabel = selecting ? '取消选择' : '选择对话';
    const hasMore = loaded && page < pages;
    const allLoaded = loaded && pages > 1 && page >= pages && items.length > 0;

    const selectionBar = (
        <HistorySelectionBar
            selecting={selecting}
            selectedCount={selected.size}
            allChecked={allChecked}
            indeterminate={indeterminate}
            disabledAll={!items.length || busy}
            deleteDisabled={!selected.size || busy}
            onToggleAll={callbacks.toggleAll}
            onDelete={callbacks.deleteSelected}
        />
    );

    if (inline) {
        return (
            <AgentTooltipProvider>
                <div className="oyiso-agent-history-inner">
                <div className="oyiso-agent-history-heading">
                    <h3 id="oyiso-agent-history-title">对话记录</h3>
                    <IconButton
                        icon={ListChecks}
                        label={manageLabel}
                        data-agent-history-manage
                        aria-pressed={String(selecting)}
                        onClick={callbacks.toggleManage}
                    />
                    <IconButton
                        icon={RefreshCw}
                        label="刷新记录"
                        data-agent-history-refresh
                        aria-busy={String(loading)}
                        onClick={callbacks.refresh}
                    />
                    <IconButton
                        icon={X}
                        label="关闭对话记录"
                        data-agent-history-back
                        onClick={onClose}
                    />
                </div>
                {selectionBar}
                <p className="oyiso-agent-history-notice" data-agent-history-notice role="status" aria-live="polite">
                    {notice}
                </p>
                <OverlayScrollBox className="oyiso-agent-history-scroll" viewportClassName="oyiso-agent-history-scroll-viewport">
                    <ul className="oyiso-agent-history-list" data-agent-history-body aria-label="历史对话" aria-busy={String(loading || loadingMore)}>
                        <HistoryRows
                            items={items}
                            inline
                            loaded={loaded}
                            loading={loading}
                            selecting={selecting}
                            selected={selected}
                            current={current}
                            busy={busy}
                            cancelling={cancelling}
                            callbacks={callbacks}
                        />
                        {hasMore ? (
                            <li className="oyiso-agent-history-more">
                                <button
                                    type="button"
                                    className="oyiso-agent-history-load-more"
                                    data-agent-history-load-more
                                    disabled={loading || loadingMore}
                                    aria-busy={String(loadingMore)}
                                    onClick={callbacks.loadMore}
                                >
                                    {loadingMore ? '正在加载…' : '加载更多'}
                                </button>
                            </li>
                        ) : null}
                        {allLoaded ? (
                            <li className="oyiso-agent-history-end">已加载全部记录</li>
                        ) : null}
                    </ul>
                </OverlayScrollBox>
                <div
                    className="oyiso-agent-history-resize"
                    data-agent-history-resize
                    role="separator"
                    tabIndex={0}
                    aria-label="调整对话记录宽度"
                    aria-orientation="vertical"
                    aria-controls="oyiso-agent-panel-history"
                />
            </div>
            </AgentTooltipProvider>
        );
    }

    return (
        <SettingsTooltipProvider>
            <div className="oyiso-agent-heading">
                <p className="description">查看对话和执行过程，或勾选对话批量删除。</p>
                <div className="oyiso-btn-group">
                    <span className="screen-reader-text" data-agent-history-count="">
                        {`已选 ${selected.size}`}
                    </span>
                    <button
                        type="button"
                        className="button"
                        data-agent-history-delete=""
                        disabled={!selected.size || busy}
                        onClick={event => callbacks.deleteSelected(event.currentTarget)}
                    >
                        <Trash2 size={13} strokeWidth={1.8} aria-hidden="true" />
                        {selected.size ? `删除所选（${selected.size}）` : '删除所选'}
                    </button>
                    <button
                        type="button"
                        className="button"
                        data-agent-history-refresh=""
                        aria-busy={String(loading)}
                        onClick={callbacks.refresh}
                    >
                        <RefreshCw size={13} strokeWidth={1.8} className={loading ? 'oyiso-settings-spinner' : undefined} aria-hidden="true" />
                        刷新
                    </button>
                </div>
            </div>
            <p role="status" aria-live="polite" data-agent-history-notice="" hidden={!notice}>{notice}</p>
            <div className="oyiso-agent-table-wrap">
                <table className="widefat striped">
                    <thead>
                        <tr>
                            <th className="check-column" data-agent-history-select-column="">
                                <AgentCheckbox
                                    data-agent-history-all=""
                                    checked={allChecked}
                                    indeterminate={indeterminate}
                                    disabled={!items.length || busy}
                                    aria-label="选择本页全部对话"
                                    onCheckedChange={checked => callbacks.toggleAll(checked)}
                                />
                            </th>
                            <th>对话</th>
                            <th>状态</th>
                            <th>更新时间</th>
                            <th>操作</th>
                        </tr>
                    </thead>
                    <tbody data-agent-history-body="" aria-busy={String(loading || loadingMore)}>
                        <HistoryRows
                            items={items}
                            inline={false}
                            loaded={loaded}
                            loading={loading}
                            selecting
                            selected={selected}
                            current={current}
                            busy={busy}
                            cancelling={cancelling}
                            callbacks={callbacks}
                        />
                    </tbody>
                </table>
            </div>
            {hasMore || allLoaded ? (
                <div className="oyiso-agent-history-footer">
                    {hasMore ? (
                        <button
                            type="button"
                            className="button"
                            data-agent-history-load-more=""
                            disabled={loading || loadingMore}
                            aria-busy={String(loadingMore)}
                            onClick={callbacks.loadMore}
                        >
                            {loadingMore ? '正在加载…' : '加载更多'}
                        </button>
                    ) : (
                        <span className="oyiso-agent-history-end">已加载全部记录</span>
                    )}
                </div>
            ) : null}
        </SettingsTooltipProvider>
    );
}

export function createAgentHistory({ api, openRun, current, updated, removed, unavailable, canDelete, deleting, closePanelHistory }) {
    const panel = document.getElementById('oyiso-agent-panel');
    const dialogs = window.oyisoAgentDialogs;
    const unavailableIds = new Set();
    const cancelling = new Set();
    let pending = [];
    let returnFocus = null;
    let busy = false;

    const lists = [...document.querySelectorAll('[data-agent-runs]')].map(root => {
        const inline = root.dataset.agentRuns === 'panel';
        const reactRoot = createRoot(root);
        for (const eventName of ['change', 'keypress']) {
            root.addEventListener(eventName, event => event.stopPropagation());
        }
        return {
            root,
            inline,
            reactRoot,
            page: 1,
            pages: 1,
            items: [],
            selected: new Set(),
            selecting: false,
            loading: false,
            loadingMore: false,
            loaded: false,
            notice: '',
            again: false,
            requestId: 0,
        };
    });

    function renderList(list) {
        list.root.toggleAttribute('data-agent-selecting', list.selecting);
        const state = {
            items: list.items,
            page: list.page,
            pages: list.pages,
            selecting: list.selecting,
            selected: new Set(list.selected),
            loading: list.loading,
            loadingMore: list.loadingMore,
            loaded: list.loaded,
            notice: list.notice,
            current: current(),
            busy,
            cancelling: new Set(cancelling),
        };
        const callbacks = {
            open: openRun,
            cancel: id => cancelTask(list, id),
            remove: (id, trigger) => confirmDelete([id], trigger),
            pick(id, checked) {
                if (checked) list.selected.add(id);
                else list.selected.delete(id);
                renderList(list);
            },
            toggleManage() {
                list.selecting = !list.selecting;
                if (!list.selecting) list.selected.clear();
                renderList(list);
            },
            toggleAll(checked) {
                list.items.forEach(item => {
                    if (checked) list.selected.add(item.id);
                    else list.selected.delete(item.id);
                });
                renderList(list);
            },
            deleteSelected(trigger) {
                confirmDelete([...list.selected], trigger);
            },
            refresh() {
                load(list);
            },
            loadMore() {
                load(list, { append: true });
            },
        };
        syncUpdate(() => {
            list.reactRoot.render(
                <HistoryView
                    inline={list.inline}
                    state={state}
                    callbacks={callbacks}
                    onClose={closePanelHistory}
                />
            );
        });
    }

    async function cancelTask(list, id) {
        if (cancelling.has(id)) return;
        cancelling.add(id);
        lists.forEach(renderList);
        try {
            updated(await api('runs/' + id + '/cancel', { method: 'POST', body: '{}' }));
            reload(true);
        } catch (error) {
            if (error.status === 404 && error.code === 'agent_task_missing') {
                unavailable(id);
            } else {
                list.notice = error.message;
                renderList(list);
                if (error.status === 409) reload(true);
            }
        } finally {
            cancelling.delete(id);
            lists.forEach(renderList);
        }
    }

    async function load(list, { append = false } = {}) {
        if (list.inline && (list.root.hidden || panel.hidden)) return;
        if (append) {
            if (list.loading || list.loadingMore || list.page >= list.pages) return;
            const requestId = ++list.requestId;
            list.loadingMore = true;
            list.notice = '';
            renderList(list);
            try {
                const nextPage = list.page + 1;
                const data = await api(`runs?page=${nextPage}`);
                if (requestId !== list.requestId) return;
                list.pages = Number.isSafeInteger(data.pages) ? Math.max(1, data.pages) : 1;
                const existing = new Set(list.items.map(item => item.id));
                const incoming = (Array.isArray(data.items) ? data.items : []).filter(
                    item => !unavailableIds.has(item.id) && !existing.has(item.id)
                );
                list.items = [...list.items, ...incoming];
                list.page = Math.min(nextPage, list.pages);
                list.loaded = true;
                list.notice = '';
            } catch (error) {
                if (requestId !== list.requestId) return;
                list.notice = error.message;
            } finally {
                if (requestId === list.requestId) {
                    list.loadingMore = false;
                    renderList(list);
                    if (list.again) {
                        list.again = false;
                        load(list);
                    }
                }
            }
            return;
        }
        if (list.loading) return;
        const requestId = ++list.requestId;
        const prevLoaded = list.loaded;
        const prevPage = list.page;
        list.loading = true;
        list.loadingMore = false;
        list.loaded = false;
        list.page = 1;
        list.notice = list.items.length ? '' : '正在读取记录…';
        renderList(list);
        try {
            const data = await api('runs?page=1');
            if (requestId !== list.requestId) return;
            list.pages = Number.isSafeInteger(data.pages) ? Math.max(1, data.pages) : 1;
            list.items = (Array.isArray(data.items) ? data.items : []).filter(item => !unavailableIds.has(item.id));
            const visibleIds = new Set(list.items.map(item => item.id));
            for (const selectedId of [...list.selected]) {
                if (!visibleIds.has(selectedId)) list.selected.delete(selectedId);
            }
            list.loaded = true;
            list.notice = '';
        } catch (error) {
            if (requestId !== list.requestId) return;
            if (list.items.length) {
                list.loaded = prevLoaded;
                list.page = prevPage;
            }
            list.notice = error.message;
        } finally {
            if (requestId === list.requestId) {
                list.loading = false;
                renderList(list);
                if (list.again) {
                    list.again = false;
                    load(list);
                }
            }
        }
    }

    function confirmDelete(ids, trigger) {
        if (!ids.length || busy || !canDelete() || !dialogs) return;
        pending = [...ids];
        returnFocus = trigger;
        dialogs.openDelete({
            description: `确定删除${ids.length === 1 ? '这条' : `所选 ${ids.length} 条`}对话及其附件？附件删除后无法恢复，正在执行的任务也会停止。`,
            onConfirm: async () => {
                if (busy || !pending.length || !canDelete()) return;
                busy = true;
                deleting(true);
                dialogs.setDeleteBusy(true);
                dialogs.setDeleteError('');
                try {
                    const result = await api('runs', { method: 'DELETE', body: JSON.stringify({ ids: pending }) });
                    result.deleted.forEach(id => unavailableIds.add(id));
                    for (const list of lists) {
                        result.deleted.forEach(id => list.selected.delete(id));
                        list.items = list.items.filter(item => !result.deleted.includes(item.id));
                        renderList(list);
                    }
                    busy = false;
                    dialogs.setDeleteBusy(false);
                    deleting(false);
                    removed(result.deleted);
                    dialogs.closeDelete();
                    reload(true);
                } catch (error) {
                    const partial = Array.isArray(error.data?.deleted) ? error.data.deleted : [];
                    if (partial.length) {
                        partial.forEach(id => unavailableIds.add(id));
                        pending = pending.filter(id => !partial.includes(id));
                        for (const list of lists) {
                            partial.forEach(id => list.selected.delete(id));
                            list.items = list.items.filter(item => !partial.includes(item.id));
                            renderList(list);
                        }
                        removed(partial);
                    }
                    dialogs.setDeleteError(error.message);
                } finally {
                    busy = false;
                    dialogs.setDeleteBusy(false);
                    deleting(false);
                    lists.forEach(renderList);
                }
            },
            onClose: () => {
                pending = [];
                const opener = returnFocus;
                returnFocus = null;
                if (opener?.isConnected && !opener.disabled && opener.closest('[hidden], [inert]') === null) {
                    opener.focus({ preventScroll: true });
                    return;
                }
                const active = document.activeElement;
                if (active && active !== document.body && active.isConnected && !active.disabled && active.closest('[hidden], [inert]') === null) {
                    return;
                }
                const scope = lists.find(list => opener && list.root.contains(opener))?.root || panel;
                const candidates = [
                    scope?.querySelector('[data-agent-history-back]:not([disabled])'),
                    scope?.querySelector('[data-agent-history-refresh]:not([disabled])'),
                    scope?.querySelector('[data-agent-history-manage]:not([disabled])'),
                    document.getElementById('oyiso-agent-prompt'),
                ];
                const target = candidates.find(el => el?.isConnected && !el.disabled && el.closest('[hidden], [inert]') === null);
                target?.focus({ preventScroll: true });
            },
        });
    }

    lists.forEach(renderList);

    function reload(force = false) {
        lists.forEach(list => {
            if (force && (list.loading || list.loadingMore)) list.again = true;
            else load(list);
        });
    }

    function forget(id) {
        unavailableIds.add(id);
        for (const list of lists) {
            list.selected.delete(id);
            list.items = list.items.filter(item => item.id !== id);
            renderList(list);
        }
        reload(true);
    }

    return {
        reload,
        forget,
        reloadPanel: () => {
            const list = lists.find(item => item.inline);
            if (list) load(list);
        },
        setCurrent: () => lists.forEach(renderList),
    };
}
