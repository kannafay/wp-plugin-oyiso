import { AlertTriangle, ArrowUpRight, CheckCircle2, Download, RefreshCw, Sparkles } from 'lucide-react';
import { categoryIcons } from './settings-navigation';

export function SettingsOverview({ menu, data, backupUrl, select }) {
    const groups = menu.filter(group => group.id !== 'plugin');
    const pageIds = new Set(menu.flatMap(group => group.pages.map(page => page.id)));
    const alerts = (data.alerts || []).filter(alert => pageIds.has(alert.page));

    function go(event, id) {
        if (event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return;
        event.preventDefault();
        select(id);
    }

    return (
        <div className="oyiso-settings-overview">
            {alerts.length ? (
                <div className="oyiso-overview-status" data-attention>
                    {alerts.map(({ page, message }) => (
                        <div key={message} className="oyiso-overview-status-row">
                            <span><AlertTriangle aria-hidden="true" />{message}</span>
                            <a href={'#tab=' + page} onClick={event => go(event, page)}>查看<ArrowUpRight aria-hidden="true" /></a>
                        </div>
                    ))}
                </div>
            ) : (
                <div className="oyiso-overview-status">
                    <div className="oyiso-overview-status-row"><span><CheckCircle2 aria-hidden="true" />暂无维护提醒</span></div>
                </div>
            )}
            <div className="oyiso-overview-grid">
                {groups.map(group => {
                    const Icon = categoryIcons[group.id];
                    return (
                        <section key={group.id} className="oyiso-overview-group">
                            <h2>{Icon ? <Icon aria-hidden="true" /> : null}{group.title}</h2>
                            <ul>
                                {group.pages.map(page => {
                                    const label = data.labels?.[page.id];
                                    return (
                                        <li key={page.id}>
                                            <a href={'#tab=' + page.id} onClick={event => go(event, page.id)}>
                                                <span>{page.title}</span>{label ? <small data-enabled={label === '已启用' || undefined}>{label}</small> : null}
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
                <span>快捷操作</span>
                <div>
                    {data.productUrl && pageIds.has('plugin-extensions/woocommerce-product-table') ? (
                        <a className="oyiso-overview-action" href={data.productUrl} target="_blank" rel="noopener noreferrer">
                            <ArrowUpRight aria-hidden="true" />打开商品信息表
                        </a>
                    ) : null}
                    {backupUrl ? <a className="oyiso-overview-action" href={backupUrl}><Download aria-hidden="true" />备份配置</a> : null}
                    {pageIds.has('oyiso-update') ? (
                        <a className="oyiso-overview-action" href="#tab=oyiso-update" onClick={event => go(event, 'oyiso-update')}>
                            <RefreshCw aria-hidden="true" />检查更新
                        </a>
                    ) : null}
                    {pageIds.has('rest-api') ? (
                        <button className="oyiso-overview-action oyiso-overview-action-primary" type="button"
                            onClick={() => document.dispatchEvent(new Event('oyiso-rest-api-copy'))}>
                            <Sparkles aria-hidden="true" />复制 API 给 AI
                        </button>
                    ) : null}
                </div>
            </div>
        </div>
    );
}
