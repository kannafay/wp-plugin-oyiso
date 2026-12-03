import { createRoot, flushSync, useEffect, useLayoutEffect, useRef, useState } from '@wordpress/element';
import { Menu } from '@base-ui/react/menu';
import { MoreHorizontal, RefreshCw, Square, SquareCheck, Trash2, X } from 'lucide-react';
import { DropdownMenuContent } from './menus';
import { IconButton } from './panel-layout';

const menuButton = <button type="button" />;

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
        <input
            type="checkbox"
            data-agent-history-pick={item.id}
            aria-label={`选择对话：${item.title}`}
            hidden={!selecting}
            checked={selected.has(item.id)}
            disabled={busy}
            onChange={event => callbacks.pick(item.id, event.currentTarget.checked)}
        />
    );
    const open = (
        <button
            type="button"
            className={inline ? 'oyiso-agent-history-open' : 'button button-small'}
            title={inline ? `${item.title}\n${item.updated}` : undefined}
            data-agent-run={item.id}
            aria-current={item.id === current ? 'true' : undefined}
            onClick={() => callbacks.open(item.id)}
        >
            {inline ? (
                <>
                    <span className="oyiso-agent-history-title">{item.title}</span>
                    <span className="oyiso-agent-history-meta">{status} · {item.updated.slice(5, 16)}</span>
                </>
            ) : '查看对话'}
        </button>
    );
    const tools = (
        <div className="oyiso-agent-history-row-actions">
            {['queued', 'running', 'waiting'].includes(item.status) ? (
                <button
                    type="button"
                    className="oyiso-agent-icon-button"
                    title="取消任务"
                    aria-label="取消任务"
                    disabled={cancelling.has(item.id)}
                    onClick={() => callbacks.cancel(item.id)}
                >
                    <Square aria-hidden="true" />
                </button>
            ) : null}
            <button
                type="button"
                className="oyiso-agent-icon-button"
                title={`删除对话：${item.title}`}
                aria-label={`删除对话：${item.title}`}
                data-agent-history-remove={item.id}
                onClick={event => callbacks.remove(item.id, event.currentTarget)}
            >
                <Trash2 aria-hidden="true" />
            </button>
        </div>
    );
    return (
        <Row className={inline ? 'oyiso-agent-history-item' : undefined}>
            {inline ? pick : <td data-agent-history-select-column hidden={!selecting}>{pick}</td>}
            {inline ? (
                <>
                    {open}
                    {tools}
                </>
            ) : (
                <>
                    <td>{item.title}</td>
                    <td>{status}</td>
                    <td>{item.updated}</td>
                    <td>{open}{tools}</td>
                </>
            )}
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
        ? <li className="oyiso-agent-history-empty">暂无对话记录</li>
        : <tr><td colSpan={5} className="oyiso-agent-history-empty">暂无对话记录</td></tr>;
}

function HistorySelectionBar({ selecting, selectedCount, allChecked, indeterminate, disabledAll, deleteDisabled, onToggleAll, onDelete }) {
    const allRef = useRef(null);
    useLayoutEffect(() => {
        if (allRef.current) allRef.current.indeterminate = indeterminate;
    }, [indeterminate]);

    return (
        <div className="oyiso-agent-history-selection" data-agent-history-selection hidden={!selecting}>
            <label>
                <input
                    ref={allRef}
                    type="checkbox"
                    data-agent-history-all
                    checked={allChecked}
                    disabled={disabledAll}
                    onChange={event => onToggleAll(event.currentTarget.checked)}
                />
                {' '}全选
            </label>
            <span data-agent-history-count>{`已选 ${selectedCount}`}</span>
            <button
                type="button"
                className="button button-small"
                data-agent-history-delete
                disabled={deleteDisabled}
                onClick={event => onDelete(event.currentTarget)}
            >
                删除
            </button>
        </div>
    );
}

export function HistoryView({ inline, state, callbacks, onClose }) {
    const { items, page, pages, selecting, selected, loading, loadingMore, loaded, notice, current, busy, cancelling } = state;
    const [menuOpen, setMenuOpen] = useState(false);
    const selectedOnPage = items.filter(item => selected.has(item.id)).length;
    const allChecked = !!items.length && selectedOnPage === items.length;
    const indeterminate = selectedOnPage > 0 && selectedOnPage < items.length;
    const manageLabel = selecting ? '取消选择' : '选择对话';
    const hasMore = loaded && page < pages;
    const allLoaded = loaded && pages > 1 && page >= pages && items.length > 0;

    useEffect(() => {
        if (!inline || !menuOpen) return;
        const close = () => setMenuOpen(false);
        window.addEventListener('resize', close);
        return () => window.removeEventListener('resize', close);
    }, [inline, menuOpen]);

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
            <div className="oyiso-agent-history-inner">
                <div className="oyiso-agent-history-heading">
                    <h3 id="oyiso-agent-history-title">对话记录</h3>
                    <Menu.Root modal={false} open={menuOpen} onOpenChange={setMenuOpen}>
                        <Menu.Trigger
                            type="button"
                            className="oyiso-agent-icon-button"
                            data-agent-history-more
                            aria-label="更多操作"
                            title="更多操作"
                        >
                            <MoreHorizontal aria-hidden="true" />
                        </Menu.Trigger>
                        <DropdownMenuContent
                            id="oyiso-agent-history-menu"
                            className="oyiso-agent-settings-menu oyiso-agent-history-menu"
                            data-agent-history-menu
                            aria-label="对话记录操作"
                        >
                            <Menu.Item
                                render={menuButton}
                                nativeButton
                                data-agent-history-manage
                                aria-pressed={String(selecting)}
                                onClick={callbacks.toggleManage}
                            >
                                <SquareCheck aria-hidden="true" />
                                <span>{manageLabel}</span>
                            </Menu.Item>
                            <Menu.Item
                                render={menuButton}
                                nativeButton
                                data-agent-history-refresh
                                aria-busy={String(loading)}
                                onClick={callbacks.refresh}
                            >
                                <RefreshCw aria-hidden="true" />
                                <span>刷新记录</span>
                            </Menu.Item>
                        </DropdownMenuContent>
                    </Menu.Root>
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
        );
    }

    return (
        <>
            <div className="oyiso-agent-heading">
                <p className="description">查看对话和执行过程，或选择对话批量删除。</p>
                <div>
                    <button
                        type="button"
                        className="button"
                        data-agent-history-manage
                        aria-pressed={String(selecting)}
                        aria-label={manageLabel}
                        title={manageLabel}
                        onClick={callbacks.toggleManage}
                    >
                        {manageLabel}
                    </button>
                    {' '}
                    <button
                        type="button"
                        className="button"
                        data-agent-history-refresh
                        aria-busy={String(loading)}
                        onClick={callbacks.refresh}
                    >
                        刷新记录
                    </button>
                </div>
            </div>
            {selectionBar}
            <p role="status" aria-live="polite" data-agent-history-notice>{notice}</p>
            <div className="oyiso-agent-table-wrap">
                <table className="widefat striped">
                    <thead>
                        <tr>
                            <th data-agent-history-select-column hidden={!selecting}>选择</th>
                            <th>对话</th>
                            <th>状态</th>
                            <th>更新时间</th>
                            <th>操作</th>
                        </tr>
                    </thead>
                    <tbody data-agent-history-body aria-busy={String(loading || loadingMore)}>
                        <HistoryRows
                            items={items}
                            inline={false}
                            loaded={loaded}
                            loading={loading}
                            selecting={selecting}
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
                            data-agent-history-load-more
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
        </>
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
            list.loaded = true;
            list.notice = '';
        } catch (error) {
            if (requestId !== list.requestId) return;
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
                    removed(result.deleted);
                    busy = false;
                    dialogs.setDeleteBusy(false);
                    dialogs.closeDelete();
                    reload(true);
                } catch (error) {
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
                if (opener?.isConnected) opener.focus({ preventScroll: true });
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
