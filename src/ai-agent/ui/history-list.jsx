import { createRoot, flushSync } from '@wordpress/element';
import { Square, Trash2 } from 'lucide-react';

function HistoryRow({ item, view, callbacks }) {
    const { inline, selecting, selected, current, busy, cancelling, statuses } = view;
    const status = statuses[item.status] || item.status;
    const Row = inline ? 'li' : 'tr';
    const pick = (
        <input type="checkbox" data-agent-history-pick={item.id} aria-label={`选择对话：${item.title}`}
            hidden={!selecting} checked={selected.has(item.id)} disabled={busy}
            onChange={event => callbacks.pick(item.id, event.currentTarget.checked)} />
    );
    const open = (
        <button type="button" className={inline ? 'oyiso-agent-history-open' : 'button button-small'}
            title={inline ? `${item.title}\n${item.updated}` : undefined} data-agent-run={item.id}
            aria-current={item.id === current ? 'true' : undefined} onClick={() => callbacks.open(item.id)}>
            {inline ? <><span className="oyiso-agent-history-title">{item.title}</span><span className="oyiso-agent-history-meta">{status} · {item.updated.slice(5, 16)}</span></> : '查看对话'}
        </button>
    );
    const tools = (
        <div className="oyiso-agent-history-row-actions">
            {['queued', 'running', 'waiting'].includes(item.status) ? (
                <button type="button" className="oyiso-agent-icon-button" title="取消任务" aria-label="取消任务"
                    disabled={cancelling.has(item.id)} onClick={() => callbacks.cancel(item.id)}><Square aria-hidden="true" /></button>
            ) : null}
            <button type="button" className="oyiso-agent-icon-button" title={`删除对话：${item.title}`} aria-label={`删除对话：${item.title}`}
                data-agent-history-remove={item.id} onClick={event => callbacks.remove(item.id, event.currentTarget)}><Trash2 aria-hidden="true" /></button>
        </div>
    );
    return (
        <Row className={inline ? 'oyiso-agent-history-item' : undefined}>
            {inline ? pick : <td data-agent-history-select-column hidden={!selecting}>{pick}</td>}
            {inline ? <>{open}{tools}</> : <><td>{item.title}</td><td>{status}</td><td>{item.updated}</td><td>{open}{tools}</td></>}
        </Row>
    );
}

function HistoryList({ view, callbacks }) {
    if (view.items.length) return view.items.map(item => <HistoryRow key={item.id} item={item} view={view} callbacks={callbacks} />);
    if (!view.loaded || view.loading) return null;
    return view.inline
        ? <li className="oyiso-agent-history-empty">暂无对话记录</li>
        : <tr><td colSpan={5} className="oyiso-agent-history-empty">暂无对话记录</td></tr>;
}

export function mountHistoryList(container, callbacks) {
    const root = createRoot(container);
    return view => flushSync(() => root.render(<HistoryList view={view} callbacks={callbacks} />));
}
