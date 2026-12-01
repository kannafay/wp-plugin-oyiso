import { AlertTriangle, ArrowUpRight, CheckCircle2, Download, RefreshCw, Sparkles } from 'lucide-react';
import { categoryIcons } from './settings-navigation';

export function SettingsOverview({ menu, data, version, backupUrl, select }) {
    const groups = menu.filter(group => group.id !== 'plugin');
    const pageIds = new Set(menu.flatMap(group => group.pages.map(page => page.id)));
    const alerts = (data.alerts || []).filter(alert => pageIds.has(alert.page));

    function go(event, id) {
        if (event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return;
        event.preventDefault();
        select(id);
    }

    function resolveBadge(pageId) {
        const badge = data.badges?.[pageId];
        if (badge && badge.label) return badge;
        const label = data.labels?.[pageId];
        if (!label) return null;
        return { label, tone: label === '已启用' ? 'success' : 'neutral' };
    }

    return (
        <div className="oyiso-settings-overview">
            {alerts.length ? (
                <div className="oyiso-overview-status" data-attention="true">
                    {alerts.map(({ page, message }) => (
                        <div key={message} className="oyiso-overview-status-row">
                            <span className="oyiso-overview-status-text">
                                <AlertTriangle size={15} strokeWidth={2} aria-hidden="true" />
                                <span>{message}</span>
                            </span>
                            <a className="oyiso-overview-status-link" href={'#tab=' + page} onClick={event => go(event, page)}>
                                处理
                                <ArrowUpRight size={13} strokeWidth={2} aria-hidden="true" />
                            </a>
                        </div>
                    ))}
                </div>
            ) : (
                <div className="oyiso-overview-status">
                    <div className="oyiso-overview-status-row">
                        <span className="oyiso-overview-status-text">
                            <CheckCircle2 size={15} strokeWidth={2} aria-hidden="true" />
                            <span>全部模块运行正常{version ? ` · v${version}` : ''}</span>
                        </span>
                        {pageIds.has('oyiso-update') ? (
                            <a className="oyiso-overview-status-link" href="#tab=oyiso-update" onClick={event => go(event, 'oyiso-update')}>
                                更新记录
                                <ArrowUpRight size={13} strokeWidth={2} aria-hidden="true" />
                            </a>
                        ) : null}
                    </div>
                </div>
            )}

            <div className="oyiso-overview-grid">
                {groups.map(group => {
                    const Icon = categoryIcons[group.id];
                    return (
                        <section key={group.id} className="oyiso-overview-group">
                            <h2>
                                {Icon ? <Icon size={15} strokeWidth={1.9} aria-hidden="true" /> : null}
                                <span>{group.title}</span>
                            </h2>
                            <ul>
                                {group.pages.map(page => {
                                    const badge = resolveBadge(page.id);
                                    return (
                                        <li key={page.id}>
                                            <a href={'#tab=' + page.id} onClick={event => go(event, page.id)}>
                                                <span className="oyiso-overview-row-label">{page.title}</span>
                                                <span className="oyiso-overview-row-meta">
                                                    {badge ? (
                                                        <small className="oyiso-badge" data-tone={badge.tone || 'neutral'}>
                                                            {badge.label}
                                                        </small>
                                                    ) : null}
                                                    <ArrowUpRight size={13} strokeWidth={1.8} className="oyiso-overview-row-arrow" aria-hidden="true" />
                                                </span>
                                            </a>
                                        </li>
                                    );
                                })}
                            </ul>
                        </section>
                    );
                })}
            </div>

            <div className="oyiso-overview-actions">
                <span className="oyiso-overview-actions-label">快捷操作</span>
                <div className="oyiso-overview-actions-list">
                    {data.productUrl && pageIds.has('plugin-extensions/woocommerce-product-table') ? (
                        <a className="oyiso-overview-action" href={data.productUrl} target="_blank" rel="noopener noreferrer">
                            <ArrowUpRight size={13} strokeWidth={1.8} aria-hidden="true" />
                            打开商品信息表
                        </a>
                    ) : null}
                    {backupUrl ? (
                        <a className="oyiso-overview-action" href={backupUrl}>
                            <Download size={13} strokeWidth={1.8} aria-hidden="true" />
                            备份配置
                        </a>
                    ) : null}
                    {pageIds.has('oyiso-update') ? (
                        <a className="oyiso-overview-action" href="#tab=oyiso-update" onClick={event => go(event, 'oyiso-update')}>
                            <RefreshCw size={13} strokeWidth={1.8} aria-hidden="true" />
                            检查更新
                        </a>
                    ) : null}
                    {pageIds.has('rest-api') ? (
                        <button
                            className="oyiso-overview-action oyiso-overview-action-primary"
                            type="button"
                            onClick={() => document.dispatchEvent(new Event('oyiso-rest-api-copy'))}
                        >
                            <Sparkles size={13} strokeWidth={1.8} aria-hidden="true" />
                            复制 API 给 AI
                        </button>
                    ) : null}
                </div>
            </div>
        </div>
    );
}
