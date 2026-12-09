import { Collapsible } from '@base-ui/react/collapsible';
import { AlertTriangle, ArrowUpRight, CheckCircle2, ChevronDown, Compass, Download, RefreshCw, Sparkles } from 'lucide-react';
import { categoryIcons } from './settings-navigation';

export function SettingsOverview({ menu, data, version, backupUrl, select, onOpenWelcome }) {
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

    const hasQuickActions = Boolean(
        onOpenWelcome
        || (data.productUrl && pageIds.has('plugin-extensions/woocommerce-product-table'))
        || backupUrl
        || pageIds.has('oyiso-update')
        || pageIds.has('rest-api')
    );

    return (
        <div className="oyiso-settings-overview">
            {alerts.length > 1 ? (
                <Collapsible.Root defaultOpen={false} className="oyiso-overview-status" data-attention="true">
                    <Collapsible.Trigger className="oyiso-overview-status-trigger">
                        <span className="oyiso-overview-status-text">
                            <span className="oyiso-overview-status-icon" aria-hidden="true">
                                <AlertTriangle size={14} strokeWidth={2} />
                            </span>
                            <span>有 {alerts.length} 项提醒待处理</span>
                        </span>
                        <span className="oyiso-overview-status-toggle">
                            <span className="oyiso-dependent-disclosure-label" aria-hidden="true">
                                <span className="oyiso-dependent-disclosure-text is-closed">展开</span>
                                <span className="oyiso-dependent-disclosure-text is-open">收起</span>
                            </span>
                            <ChevronDown size={14} strokeWidth={2} className="oyiso-settings-disclosure-chevron" aria-hidden="true" />
                        </span>
                    </Collapsible.Trigger>
                    <Collapsible.Panel className="oyiso-settings-collapsible" keepMounted>
                        <div className="oyiso-settings-collapsible-clip">
                            <div className="oyiso-overview-status-list">
                                {alerts.map(({ page, message }) => (
                                    <div key={message} className="oyiso-overview-status-item">
                                        <span className="oyiso-overview-status-item-text">
                                            <span className="oyiso-overview-status-dot" aria-hidden="true" />
                                            <span>{message}</span>
                                        </span>
                                        <a className="oyiso-overview-status-link" href={'#tab=' + page} onClick={event => go(event, page)}>
                                            处理
                                            <ArrowUpRight size={13} strokeWidth={2} aria-hidden="true" />
                                        </a>
                                    </div>
                                ))}
                            </div>
                        </div>
                    </Collapsible.Panel>
                </Collapsible.Root>
            ) : alerts.length === 1 ? (
                <div className="oyiso-overview-status" data-attention="true">
                    <div className="oyiso-overview-status-row">
                        <span className="oyiso-overview-status-text">
                            <span className="oyiso-overview-status-icon" aria-hidden="true">
                                <AlertTriangle size={14} strokeWidth={2} />
                            </span>
                            <span>{alerts[0].message}</span>
                        </span>
                        <a className="oyiso-overview-status-link" href={'#tab=' + alerts[0].page} onClick={event => go(event, alerts[0].page)}>
                            处理
                            <ArrowUpRight size={13} strokeWidth={2} aria-hidden="true" />
                        </a>
                    </div>
                </div>
            ) : (
                <div className="oyiso-overview-status">
                    <div className="oyiso-overview-status-row">
                        <span className="oyiso-overview-status-text">
                            <span className="oyiso-overview-status-icon" aria-hidden="true">
                                <CheckCircle2 size={14} strokeWidth={2} />
                            </span>
                            <span>全部模块运行正常</span>
                            {version ? <span className="oyiso-overview-version-tag">v{version}</span> : null}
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

            {hasQuickActions ? (
                <div className="oyiso-overview-actions">
                    <div className="oyiso-overview-actions-list">
                        {onOpenWelcome ? (
                            <button className="oyiso-overview-action" type="button" onClick={onOpenWelcome}>
                                <Compass size={13} strokeWidth={1.8} aria-hidden="true" />
                                快速引导
                            </button>
                        ) : null}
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
            ) : null}

            <div className="oyiso-overview-grid">
                {groups.map(group => {
                    const Icon = categoryIcons[group.id];
                    return (
                        <section key={group.id} className="oyiso-overview-group">
                            <div className="oyiso-overview-group-head">
                                {Icon ? (
                                    <span className="oyiso-overview-group-icon" aria-hidden="true">
                                        <Icon size={14} strokeWidth={1.9} />
                                    </span>
                                ) : null}
                                <h2>{group.title}</h2>
                            </div>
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
        </div>
    );
}
