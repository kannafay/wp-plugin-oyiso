import { createPortal, createRoot, flushSync, Fragment, useRef, useState } from '@wordpress/element';
import { Check, ChevronLeft, ChevronRight, Code2, ExternalLink, FileText, Globe, ListChecks, ListTree, LoaderCircle, Package, Plug, ShieldCheck, ShoppingBag, Trash2, Wrench } from 'lucide-react';
import { AgentCheckbox, AgentTooltip, AgentTooltipProvider, SmoothDetails } from './panel-layout';

export const proposalFieldLabels = {
    description: '长描述', short_description: '短描述', seo_title: 'SEO 标题',
    seo_description: 'SEO 描述', seo_keywords: '目标关键词', title: '标题', content: '正文', excerpt: '摘要',
};
const permissionNotice = '此工具未获写入授权，请在 AI Agent 的工具权限中授权并保存。';
const savedStates = { pending: '尚未保存', applied: '已保存', reverted: '已撤回', filled: '已填入编辑器，尚未保存' };
const trashStates = { pending: '等待确认', applied: '已移入回收站', reverted: '已恢复', dismissed: '已取消' };
const mcpStates = { pending: '等待确认', executing: '已提交执行，请核对实际结果', completed: '已执行', dismissed: '已取消', failed: '执行失败，请先核对实际结果' };
const permissionStates = { pending: '等待授权', approved: '已授权', dismissed: '暂未授权' };
const pluginEnableStates = { pending: '等待开启', approved: '已开启', dismissed: '暂未开启' };
const questionStates = { pending: '等待选择', answered: '已回答', dismissed: '已跳过' };

const kindIcons = {
    product: Package,
    trash: Trash2,
    content: FileText,
    post_status: Globe,
    menu: ListTree,
    orders: ShoppingBag,
    plugin: Plug,
    mcp: Wrench,
    permission: ShieldCheck,
    question: ListChecks,
};

function Proposal({ item, kind, iconKind, index, title, status, headerExtra, children }) {
    const badgeKind = iconKind || kind;
    const KindIcon = kindIcons[badgeKind] || Wrench;
    return (
        <section
            className="oyiso-agent-change"
            data-agent-proposal-id={item.id}
            data-agent-proposal-kind={kind}
            data-agent-proposal-icon={badgeKind}
            data-agent-proposal-message={index}
            data-agent-content-change={kind === 'content' ? item.id : undefined}
            data-status={item.status}
        >
            <div className="oyiso-agent-change-heading">
                <div className="oyiso-agent-change-title-group">
                    <span className="oyiso-agent-change-icon" aria-hidden="true">
                        <KindIcon size={14} strokeWidth={2} />
                    </span>
                    <h4>{title}</h4>
                </div>
                {headerExtra || (status ? <span className="oyiso-agent-change-status" data-status={item.status}>{status}</span> : null)}
            </div>
            {['blocked', 'needs_review'].includes(item.workflow?.phase) ? (
                <div className="oyiso-agent-change-alert" data-phase={item.workflow.phase}>
                    <p className="description">{item.workflow.notice}</p>
                </div>
            ) : null}
            {children}
        </section>
    );
}

function ProposalButton({ primary, danger, loading = false, children, ...props }) {
    const style = primary ? ' button-primary' : danger ? ' oyiso-button-danger' : '';
    return (
        <button type="button" className={'button' + style} {...props}>
            {loading ? <LoaderCircle size={13} className="oyiso-agent-spinner" aria-hidden="true" /> : null}
            {children}
        </button>
    );
}

function busy(view, id, blockCancelled = true) {
    return !view.enabled || view.sending || view.changing.has(id)
        || ['queued', 'running'].includes(view.run?.status) || (blockCancelled && view.run?.status === 'cancelled');
}

function FieldDiff({ field, before, after, pending, html, sourceAllowed, contentText }) {
    const [source, setSource] = useState(false);
    const hasBefore = Boolean(String(before || '').trim());
    const hasAfter = Boolean(String(after || '').trim());
    const badge = !hasBefore && hasAfter
        ? { tone: 'added', label: '新增' }
        : hasBefore && !hasAfter
            ? { tone: 'removed', label: '清空' }
            : { tone: 'modified', label: '修改' };
    const beforeDisplay = (html && !source ? contentText(before) : before) || '（空）';
    const afterDisplay = (html && !source ? contentText(after) : after) || '（空）';
    const sourceToggle = sourceAllowed && html ? (
        <label className={`oyiso-agent-source-toggle${source ? ' is-active' : ''}`} onClick={event => event.stopPropagation()}>
            <AgentCheckbox checked={source} onCheckedChange={setSource} aria-label="查看 HTML" />
            <Code2 size={12} strokeWidth={2} aria-hidden="true" />
            <span>HTML</span>
        </label>
    ) : null;

    return (
        <SmoothDetails
            className="oyiso-agent-field-diff"
            open={pending}
            summary={(
                <span className="oyiso-agent-field-summary-main">
                    <span className="oyiso-agent-field-label">{proposalFieldLabels[field] || field}</span>
                    <span className={`oyiso-agent-field-badge is-${badge.tone}`}>{badge.label}</span>
                </span>
            )}
        >
            <div className="oyiso-agent-field-body">
                {!hasBefore ? (
                    <div className="oyiso-agent-diff-columns is-single">
                        <div className="oyiso-agent-diff-col is-after">
                            <div className="oyiso-agent-diff-col-head">
                                <p className="description">新增内容</p>
                                {sourceToggle}
                            </div>
                            <pre className={source ? 'is-source' : undefined}>{afterDisplay}</pre>
                        </div>
                    </div>
                ) : (
                    <div className="oyiso-agent-diff-columns">
                        <div className="oyiso-agent-diff-col is-before">
                            <div className="oyiso-agent-diff-col-head">
                                <p className="description">原内容</p>
                            </div>
                            <pre className={source ? 'is-source' : undefined}>{beforeDisplay}</pre>
                        </div>
                        <div className="oyiso-agent-diff-col is-after">
                            <div className="oyiso-agent-diff-col-head">
                                <p className="description">拟修改</p>
                                {sourceToggle}
                            </div>
                            <pre className={source ? 'is-source' : undefined}>{afterDisplay}</pre>
                        </div>
                    </div>
                )}
            </div>
        </SmoothDetails>
    );
}

function Differences({ change, htmlFields, sourceAllowed = false, contentText }) {
    return Object.entries(change.after || {}).map(([field, after]) => {
        const before = change.before?.[field] || '';
        if (before === after) return null;
        return (
            <FieldDiff
                key={field}
                field={field}
                before={before}
                after={after}
                pending={change.status === 'pending'}
                html={htmlFields.includes(field)}
                sourceAllowed={sourceAllowed}
                contentText={contentText}
            />
        );
    });
}

function TrashDetails({ change, view, commands }) {
    const states = { publish: '已发布', private: '私密', draft: '草稿', pending: '待审核', future: '定时发布' };
    const pending = change.status === 'pending';
    const working = view.changing.has(change.id);
    const permitted = view.mayWrite(pending ? 'oyiso/apply-product-trash' : 'oyiso/revert-product-trash');
    const showFooter = pending || change.status === 'applied';
    return (
        <>
            <div className="oyiso-agent-change-body">
                <div className="oyiso-agent-meta-chips">
                    <span className="oyiso-agent-meta-chip">SKU：{change.sku || '未设置'}</span>
                    <span className="oyiso-agent-meta-chip">原状态：{states[change.previous_status] || change.previous_status || '未知'}</span>
                    <span className="oyiso-agent-meta-chip">关联变体：{change.variation_count || 0}</span>
                </div>
                {change.reason ? <p className="oyiso-agent-change-reason">{change.reason}</p> : null}
            </div>
            {showFooter ? (
                <div className="oyiso-agent-change-footer">
                    {pending ? <p className="description">{permitted ? '确认后移入回收站，商品及关联变体从前台下架，图片和历史订单保留。' : permissionNotice}</p> : null}
                    {change.status === 'applied' && !permitted ? <p className="description">{permissionNotice}</p> : null}
                    {pending ? (
                        <div className="oyiso-agent-product-actions">
                            <ProposalButton disabled={busy(view, change.id)} onClick={() => commands.applyChange(change.id, 'dismiss')}>不删除</ProposalButton>
                            <ProposalButton danger loading={working} disabled={!permitted || busy(view, change.id)} onClick={event => commands.confirmProductTrash(change, event.currentTarget)}>移入回收站</ProposalButton>
                        </div>
                    ) : null}
                    {change.status === 'applied' ? (
                        <div className="oyiso-agent-product-actions">
                            <ProposalButton loading={working} disabled={!permitted || busy(view, change.id, false)} onClick={() => commands.applyChange(change.id, 'restore')}>恢复商品</ProposalButton>
                        </div>
                    ) : null}
                </div>
            ) : null}
        </>
    );
}

function ProductCard({ change, index, view, commands }) {
    const trash = change.type === 'trash';
    const status = view.proposalLabel(change) || (trash ? trashStates : savedStates)[change.status] || change.status;
    const review = trash ? null : view.editorReview(change.product_id, change);
    const canFill = !trash && view.canFillProposal(change) && review.inEditor && ['pending', 'filled'].includes(change.status);
    const canApply = !trash && change.status === 'pending' && (!change.workflow || ['pending', 'awaiting_save'].includes(change.workflow.phase)) && !canFill;
    const action = change.status === 'applied' ? 'revert' : 'apply';
    const permitted = view.mayWrite(`oyiso/${action}-product-update`);
    const working = view.changing.has(change.id);
    const disabled = !permitted || busy(view, change.id, action === 'apply');
    const title = <>{change.name}<span className="oyiso-agent-change-id">（#{change.product_id}）</span></>;
    return (
        <Proposal item={change} kind="product" iconKind={trash ? 'trash' : 'product'} index={index} title={title} status={status}>
            {trash ? <TrashDetails change={change} view={view} commands={commands} /> : (
                <>
                    <Differences change={change} htmlFields={['description', 'short_description']} sourceAllowed contentText={view.contentText} />
                    {canApply || canFill || change.status === 'applied' ? (
                        <div className="oyiso-agent-change-footer">
                            {!permitted ? <p className="description">{permissionNotice}</p> : null}
                            {canFill && review.changed ? <p className="description">当前内容已更新，可以按原要求重新生成预览。</p> : null}
                            <div className="oyiso-agent-product-actions">
                                {canApply || change.status === 'applied' ? (
                                    <ProposalButton primary={action === 'apply'} loading={working} disabled={disabled} onClick={() => commands.applyChange(change.id, action)}>
                                        {action === 'apply' ? '应用修改' : '撤回修改'}
                                    </ProposalButton>
                                ) : null}
                                {canFill ? (
                                    <ProposalButton primary loading={working} disabled={disabled} data-agent-regenerate={review.changed ? change.id : undefined}
                                        onClick={event => review.changed ? commands.regenerate(change, 'product') : commands.requestEditorFill(change, 'product', event.currentTarget)}>
                                        {review.changed ? '按当前内容重新生成' : change.status === 'filled' ? '重新填入当前编辑器' : '填入当前编辑器'}
                                    </ProposalButton>
                                ) : null}
                            </div>
                        </div>
                    ) : null}
                </>
            )}
        </Proposal>
    );
}

function ContentActions({ change, view, commands }) {
    const { inEditor, changed } = view.editorReview(change.post_id, change);
    const draft = change.kind === 'draft';
    const applied = change.status === 'applied';
    const fillable = ['pending', 'filled'].includes(change.status);
    const canFill = inEditor && view.canFillProposal(change) && !draft && fillable;
    const canApply = change.status === 'pending' && (!change.workflow || ['pending', 'awaiting_save'].includes(change.workflow.phase));
    if (!canApply && !canFill && !(applied && !draft)) return null;
    const permission = draft ? 'oyiso/create-post-draft' : applied ? 'oyiso/revert-post-update' : 'oyiso/apply-post-update';
    const permitted = view.mayWrite(permission);
    const working = view.changing.has(change.id);
    const separate = draft && view.currentPostId > 0;
    const editorAction = changed ? ['regenerate', '按当前内容重新生成'] : ['editor', change.status === 'filled' ? '重新填入当前编辑器' : '填入当前编辑器'];
    let options;
    if (change.status === 'filled') options = [editorAction];
    else if (applied) options = [['revert', '撤回修改']];
    else if (draft) options = [['apply', separate ? '另外创建草稿' : '创建草稿'], ['dismiss', '取消']];
    else options = [inEditor ? editorAction : ['apply', '保存到站点'], ['dismiss', '取消']];

    function act(action, trigger) {
        if (action === 'regenerate') commands.regenerate(change);
        else if (action === 'editor') commands.requestEditorFill(change, 'post', trigger);
        else commands.applyContent(change, action);
    }
    return (
        <>
            {!permitted ? <p className="description">{permissionNotice}</p> : null}
            {separate ? <p className="description">此方案将另外创建一份独立草稿。</p> : null}
            {inEditor && fillable && !draft ? <p className="description">{changed ? '当前内容已更新，可以按原要求重新生成预览。' : '填入后请检查内容，再使用 WordPress 的保存按钮。'}</p> : null}
            <div className="oyiso-agent-content-actions">
                {options.map(([action, label]) => (
                    <ProposalButton
                        key={action}
                        primary={action === 'apply' || action === 'editor' || action === 'regenerate'}
                        loading={working && action !== 'dismiss'}
                        disabled={busy(view, change.id, action !== 'revert') || (action !== 'dismiss' && !permitted)}
                        data-agent-regenerate={action === 'regenerate' ? change.id : undefined}
                        onClick={event => act(action, event.currentTarget)}
                    >
                        {label}
                    </ProposalButton>
                ))}
            </div>
        </>
    );
}

function ContentCard({ change, index, view, commands }) {
    const title = <>{change.title || '未命名'}<span className="oyiso-agent-change-id">{change.post_id ? `（#${change.post_id}）` : '（新草稿）'}</span></>;
    const status = view.proposalLabel(change) || (change.kind === 'draft' && change.status === 'applied' ? '草稿已创建' : savedStates[change.status]) || change.status;
    const url = /^(https?:\/\/|\/(?!\/))/i.test(change.url || '') ? change.url : '';
    return (
        <Proposal item={change} kind="content" index={index} title={title} status={status}>
            <Differences change={change} htmlFields={['content', 'excerpt']} sourceAllowed contentText={view.contentText} />
            <div className="oyiso-agent-change-footer">
                <ContentActions change={change} view={view} commands={commands} />
                {url ? (
                    <a className="button" href={url} target="_blank" rel="noopener noreferrer">
                        <ExternalLink size={13} strokeWidth={2} aria-hidden="true" />
                        打开草稿
                    </a>
                ) : null}
            </div>
        </Proposal>
    );
}

function OrderPreview({ action }) {
    const results = { applied: '已修改', unchanged: '无需修改', executing: '核对中', needs_review: '请核对' };
    return (
        <div className="oyiso-agent-change-body is-table">
            <div className="oyiso-agent-order-preview">
                <table>
                    <thead><tr>{['订单', '修改前', '修改为', '结果'].map(label => <th key={label} scope="col">{label}</th>)}</tr></thead>
                    <tbody>
                        {action.orders.items.map(item => {
                            const actual = item.actual_status === item.before ? item.before_label : item.actual_status === item.after ? item.after_label : item.actual_status;
                            const outcome = item.result === 'needs_review' && actual ? `请核对：${actual}` : results[item.result] || (action.status === 'pending' ? '待确认' : '未执行');
                            const tone = item.result === 'applied'
                                ? 'applied'
                                : item.result === 'needs_review'
                                    ? 'review'
                                    : item.result === 'executing'
                                        ? 'executing'
                                        : action.status === 'pending' && !item.result
                                            ? 'pending'
                                            : 'muted';
                            return (
                                <tr key={item.id || item.number}>
                                    <td className="oyiso-agent-order-num">#{item.number || item.id}</td>
                                    <td>{item.before_label || item.before}</td>
                                    <td><span className="oyiso-agent-order-target">{item.after_label || item.after}</span></td>
                                    <td>
                                        <AgentTooltip content={item.actual_status ? `实际状态：${item.actual_status}` : ''} side="top">
                                            <span className={`oyiso-agent-order-result is-${tone}`}>{outcome}</span>
                                        </AgentTooltip>
                                    </td>
                                </tr>
                            );
                        })}
                    </tbody>
                </table>
            </div>
        </div>
    );
}

function ToolPreview({ action }) {
    if (action.orders) return <OrderPreview action={action} />;
    if (action.menu_action) {
        const m = action.menu_action;
        const ops = { add: '添加菜单项', update: '修改菜单项', remove: '移除菜单项' };
        const types = { page: '页面', post: '文章', taxonomy: '分类', custom: '自定义链接' };
        const typeLabel = types[m.item_type] || m.item_type || '菜单项';
        const titleChanged = m.operation === 'update' && m.before_title && m.before_title !== m.title;
        const urlChanged = m.operation === 'update' && m.before_url && m.before_url !== m.url;
        return (
            <div className="oyiso-agent-change-body">
                <dl className="oyiso-agent-plugin-preview">
                    <dt>导航菜单</dt><dd>{m.menu_name}（#{m.menu_id}）</dd>
                    <dt>操作</dt><dd>{ops[m.operation] || m.operation}</dd>
                    <dt>标题</dt><dd>{titleChanged ? `${m.before_title} → ${m.title}` : m.title}</dd>
                    <dt>类型</dt>
                    <dd>
                        {typeLabel}
                        {m.object_id ? `（#${m.object_id}）` : ''}
                        {m.object_status === 'draft' ? <span className="oyiso-agent-menu-draft-tag">草稿</span> : null}
                    </dd>
                    {m.url ? <><dt>链接</dt><dd>{urlChanged ? `${m.before_url} → ${m.url}` : <code>{m.url}</code>}</dd></> : null}
                    {m.parent_id > 0 ? <><dt>父级</dt><dd>{m.parent_title || `#${m.parent_id}`}</dd></> : null}
                    {m.position > 0 ? <><dt>顺序</dt><dd>第 {m.position} 位</dd></> : null}
                </dl>
            </div>
        );
    }
    if (action.post_status) {
        const s = action.post_status;
        return (
            <div className="oyiso-agent-change-body">
                <dl className="oyiso-agent-plugin-preview">
                    <dt>{s.post_type === 'page' ? '页面' : '文章'}</dt><dd>{s.title}（#{s.post_id}）</dd>
                    <dt>状态变化</dt><dd>{s.before_label || s.before} → {s.after_label || s.after}</dd>
                    {s.url ? <><dt>链接</dt><dd><code>{s.url}</code></dd></> : null}
                </dl>
            </div>
        );
    }
    if (action.plugin) {
        const state = value => ({ active: '已启用', inactive: '已停用', network_active: '网络启用' })[value] || value;
        return (
            <div className="oyiso-agent-change-body">
                <dl className="oyiso-agent-plugin-preview">
                    <dt>插件标识</dt><dd><code>{action.plugin.file}</code></dd>
                    <dt>版本</dt><dd>{action.plugin.version || '未标注'}</dd>
                    <dt>状态变化</dt><dd>{state(action.plugin.before)} → {state(action.plugin.after)}</dd>
                </dl>
            </div>
        );
    }
    let parameters = action.input_json;
    try { parameters = JSON.stringify(JSON.parse(parameters), null, 2); } catch { /* Older records can hold plain text. */ }
    return (
        <>
            <div className="oyiso-agent-tool-meta">
                <code>{action.name}</code>
            </div>
            <SmoothDetails
                className="oyiso-agent-field-diff"
                open={action.status === 'pending'}
                summary={(
                    <span className="oyiso-agent-field-summary-main">
                        <span className="oyiso-agent-field-label">操作参数</span>
                    </span>
                )}
            >
                <div className="oyiso-agent-field-body">
                    <pre className="oyiso-agent-mcp-result">{parameters}</pre>
                </div>
            </SmoothDetails>
        </>
    );
}

function ToolCard({ change: action, index, view, commands }) {
    const kind = action.orders ? 'orders' : action.menu_action ? 'menu' : action.post_status ? 'post_status' : 'mcp';
    const iconKind = action.orders ? 'orders' : action.plugin ? 'plugin' : action.menu_action ? 'menu' : action.post_status ? 'post_status' : 'mcp';
    const operation = action.plugin?.after === 'active' ? '启用' : '停用';
    const permitted = view.mayWrite(action.name);
    const working = view.changing.has(action.id);
    const menuOp = action.menu_action?.operation;
    const isDanger = menuOp === 'remove';
    let label = '确认执行';
    if (action.orders) label = `确认修改 ${action.orders.items.length} 个订单`;
    else if (action.plugin) label = `确认${operation}`;
    else if (action.menu_action) label = menuOp === 'add' ? '确认添加菜单项' : menuOp === 'remove' ? '确认移除菜单项' : '确认修改菜单项';
    else if (action.post_status) label = action.post_status.after === 'publish' ? '确认发布' : '确认修改状态';

    let notice = '确认后将调用此工具修改站点。';
    if (action.orders) notice = '仅修改以上订单的状态，不执行收款或退款。确认后会触发 WooCommerce 状态变更流程，可能发送订单通知。';
    else if (action.plugin) notice = `确认后将${operation}此插件，可能影响站点相关功能。`;
    else if (action.menu_action) {
        if (menuOp === 'remove') notice = '确认后仅从导航菜单移除此菜单项，原页面或文章不会被删除。';
        else if (menuOp === 'add' && action.menu_action.object_status === 'draft') notice = '确认后将添加到导航菜单。注意：目标内容当前仍是草稿，发布前访客不可见。';
        else if (menuOp === 'add') notice = '确认后将添加此菜单项到导航菜单。';
        else notice = '确认后将更新导航菜单中的此菜单项。';
    } else if (action.post_status) {
        notice = action.post_status.after === 'publish' ? '确认后将公开发布此内容，前台访客即可访问。' : '确认后将变更此内容的发布状态。';
    }
    return (
        <Proposal item={action} kind={kind} iconKind={iconKind} index={index} title={action.label} status={mcpStates[action.status] || action.status}>
            <ToolPreview action={action} />
            {action.result ? (
                <SmoothDetails
                    className="oyiso-agent-field-diff"
                    summary={(
                        <span className="oyiso-agent-field-summary-main">
                            <span className="oyiso-agent-field-label">执行结果</span>
                        </span>
                    )}
                >
                    <div className="oyiso-agent-field-body">
                        <pre className="oyiso-agent-mcp-result">{action.result}</pre>
                    </div>
                </SmoothDetails>
            ) : null}
            {action.status === 'pending' ? (
                <div className="oyiso-agent-change-footer">
                    <p className="description">{permitted ? notice : permissionNotice}</p>
                    <div className="oyiso-agent-mcp-actions">
                        {[[false, 'dismiss', '取消'], [true, 'execute', label]].map(([primary, decision, text]) => (
                            <ProposalButton
                                key={decision}
                                primary={primary && !isDanger}
                                danger={primary && isDanger}
                                loading={working && primary}
                                disabled={busy(view, action.id) || (primary && !permitted)}
                                onClick={() => commands.applyChange(action.id, decision, 'mcp')}
                            >
                                {working ? '处理中…' : text}
                            </ProposalButton>
                        ))}
                    </div>
                </div>
            ) : null}
        </Proposal>
    );
}

function PermissionCard({ change: request, index, view, commands }) {
    const plugins = Array.isArray(request.plugins) ? request.plugins : [];
    const tools = Array.isArray(request.tools) ? request.tools : [];
    const hasPlugins = plugins.length > 0;
    const hasTools = tools.length > 0;
    const pending = request.status === 'pending';
    const working = view.changing.has(request.id);
    const title = hasPlugins && hasTools ? '开启插件与写入授权' : hasPlugins ? '开启插件工具' : '工具写入授权';
    const statusMap = hasPlugins && !hasTools ? pluginEnableStates : permissionStates;
    const footerNotice = hasPlugins && !hasTools
        ? '开启后助手可查询并使用该插件的只读工具；如需写入仍须授权与确认。'
        : hasPlugins && hasTools
            ? '确认后将开启以上插件并授予写入权限，正式修改站点前仍需在操作卡片中确认。'
            : '仅开启以上工具权限，正式修改站点前仍需在操作卡片中确认。';
    const dismissLabel = hasPlugins && !hasTools ? '暂不开启' : '暂不授权';
    const approveLabel = working
        ? (hasPlugins && !hasTools ? '开启中…' : '授权中…')
        : (hasPlugins && hasTools ? '开启并授权' : hasPlugins ? '开启并继续' : '授权并继续');
    return (
        <Proposal item={request} kind="permission" index={index} title={title} status={statusMap[request.status] || request.status}>
            <div className="oyiso-agent-change-body">
                {request.reason ? <p className="oyiso-agent-perm-reason">{request.reason}</p> : null}
                <ul className="oyiso-agent-perm-list">
                    {plugins.map(plugin => (
                        <li key={`plugin:${plugin.id}`} className="oyiso-agent-perm-item is-plugin" data-agent-perm-plugin={plugin.id}>
                            <span className="oyiso-agent-perm-source">{plugin.kind === 'pending' ? '插件开关' : '插件工具'}</span>
                            <span className="oyiso-agent-perm-label">{plugin.label || plugin.id}</span>
                            <span className="oyiso-agent-perm-meta">
                                {plugin.kind === 'pending'
                                    ? (plugin.tool_count > 0 ? `开启 MCP 并启用 ${plugin.tool_count} 个工具` : '开启插件 MCP 功能')
                                    : (plugin.tool_count > 0 ? `启用 ${plugin.tool_count} 个工具` : '启用插件工具')}
                            </span>
                        </li>
                    ))}
                    {tools.map(tool => (
                        <li key={tool.name} className="oyiso-agent-perm-item">
                            <span className="oyiso-agent-perm-source">{tool.source_label || tool.source || '工具'}</span>
                            <span className="oyiso-agent-perm-label">{tool.label || tool.name}</span>
                            <code className="oyiso-agent-perm-code">{tool.name}</code>
                        </li>
                    ))}
                </ul>
            </div>
            {pending ? (
                <div className="oyiso-agent-change-footer">
                    <p className="description">{footerNotice}</p>
                    <div className="oyiso-agent-mcp-actions">
                        <ProposalButton disabled={busy(view, request.id)} onClick={() => commands.decidePermission(request.id, 'dismiss')}>
                            {dismissLabel}
                        </ProposalButton>
                        <ProposalButton primary loading={working} disabled={busy(view, request.id)} onClick={() => commands.decidePermission(request.id, 'approve')}>
                            {approveLabel}
                        </ProposalButton>
                    </div>
                </div>
            ) : null}
        </Proposal>
    );
}

function QuestionCard({ change: request, index, view, commands }) {
    const questions = Array.isArray(request.questions) ? request.questions : [];
    const answers = Array.isArray(request.answers) ? request.answers : [];
    const pending = request.status === 'pending';
    const working = view.changing.has(request.id);
    const disabled = busy(view, request.id);
    const [step, setStep] = useState(0);
    const [drafts, setDrafts] = useState(() => ({}));
    const customInputRef = useRef(null);

    const safeStep = questions.length ? Math.min(step, questions.length - 1) : 0;
    const currentQ = questions[safeStep] || null;
    const multiStep = questions.length > 1;
    const resolvedTitle = request.title || questions[0]?.question || '选择确认';
    const cardTitle = pending && currentQ ? currentQ.question : resolvedTitle;

    const getDraft = q => drafts[q.id] || { selected: [], useCustom: false, customText: '' };
    const isComplete = q => {
        const d = getDraft(q);
        return d.selected.length > 0 || (d.useCustom && d.customText.trim().length > 0);
    };
    const allComplete = questions.length > 0 && questions.every(isComplete);

    function updateDraft(qid, updater) {
        setDrafts(prev => {
            const current = prev[qid] || { selected: [], useCustom: false, customText: '' };
            return { ...prev, [qid]: updater(current) };
        });
    }

    function toggleOption(q, optionId) {
        if (disabled) return;
        updateDraft(q.id, current => {
            if (!q.multi_select) {
                return { ...current, selected: [optionId], useCustom: false };
            }
            const exists = current.selected.includes(optionId);
            return {
                ...current,
                selected: exists ? current.selected.filter(id => id !== optionId) : [...current.selected, optionId],
            };
        });
    }

    function toggleCustom(q) {
        if (disabled) return;
        const nextOpen = !q.multi_select ? true : !getDraft(q).useCustom;
        updateDraft(q.id, current => {
            if (!q.multi_select) {
                return { ...current, selected: [], useCustom: true };
            }
            return { ...current, useCustom: !current.useCustom };
        });
        if (nextOpen) {
            requestAnimationFrame(() => customInputRef.current?.focus?.());
        }
    }

    function handleSubmit() {
        if (disabled || !allComplete) return;
        const payload = questions.map(q => {
            const d = getDraft(q);
            return {
                question_id: q.id,
                selected: q.multi_select ? d.selected : (d.useCustom ? [] : d.selected),
                custom_text: d.useCustom ? d.customText.trim() : '',
            };
        });
        commands.answerQuestion(request.id, 'submit', payload);
    }

    const currentDraft = currentQ ? getDraft(currentQ) : null;
    const currentDone = currentQ ? isComplete(currentQ) : false;

    const pendingHeaderExtra = pending && currentQ ? (
        <div className="oyiso-agent-q-header-meta">
            {currentQ.multi_select ? <span className="oyiso-agent-q-mode">多选</span> : null}
            {multiStep ? (
                <div className="oyiso-agent-q-step-nav" role="tablist" aria-label="问题进度">
                    {questions.map((q, idx) => {
                        const done = isComplete(q);
                        const active = idx === safeStep;
                        return (
                            <button
                                key={q.id}
                                type="button"
                                role="tab"
                                aria-selected={active}
                                aria-label={`第 ${idx + 1} 题`}
                                className={`oyiso-agent-q-step-dot${active ? ' is-active' : ''}${done ? ' is-done' : ''}`}
                                onClick={() => setStep(idx)}
                            />
                        );
                    })}
                    <span className="oyiso-agent-q-step-count">{safeStep + 1} / {questions.length}</span>
                </div>
            ) : null}
        </div>
    ) : null;

    return (
        <Proposal
            item={request}
            kind="question"
            index={index}
            title={cardTitle}
            status={pending ? '' : (questionStates[request.status] || request.status)}
            headerExtra={pendingHeaderExtra}
        >
            {pending && currentQ ? (
                <>
                    <div className="oyiso-agent-change-body oyiso-agent-q-body">
                        <div
                            className="oyiso-agent-q-options"
                            role={currentQ.multi_select ? 'group' : 'radiogroup'}
                            aria-label={currentQ.question}
                        >
                            {(currentQ.options || []).map(opt => {
                                const selected = currentDraft.selected.includes(opt.id);
                                return (
                                    <button
                                        key={opt.id}
                                        type="button"
                                        role={currentQ.multi_select ? 'checkbox' : 'radio'}
                                        aria-checked={selected}
                                        disabled={disabled}
                                        className={`oyiso-agent-q-option${selected ? ' is-selected' : ''}`}
                                        data-agent-q-option={opt.id}
                                        onClick={() => toggleOption(currentQ, opt.id)}
                                    >
                                        <span className={`oyiso-agent-q-indicator ${currentQ.multi_select ? 'is-check' : 'is-radio'}`} aria-hidden="true">
                                            {selected ? (currentQ.multi_select ? <Check size={11} strokeWidth={2.6} /> : <span className="oyiso-agent-q-dot" />) : null}
                                        </span>
                                        <span className="oyiso-agent-q-option-main">
                                            <span className="oyiso-agent-q-option-head">
                                                <span className="oyiso-agent-q-option-label">{opt.label}</span>
                                                {opt.recommended ? <span className="oyiso-agent-q-rec">推荐</span> : null}
                                            </span>
                                            {opt.description ? <span className="oyiso-agent-q-option-desc">{opt.description}</span> : null}
                                        </span>
                                    </button>
                                );
                            })}

                            {currentQ.allow_custom !== false ? (
                                <div className={`oyiso-agent-q-other${currentDraft.useCustom ? ' is-selected' : ''}`}>
                                    <button
                                        type="button"
                                        role={currentQ.multi_select ? 'checkbox' : 'radio'}
                                        aria-checked={currentDraft.useCustom}
                                        disabled={disabled}
                                        className={`oyiso-agent-q-option is-other${currentDraft.useCustom ? ' is-selected' : ''}`}
                                        data-agent-q-custom-toggle=""
                                        onClick={() => toggleCustom(currentQ)}
                                    >
                                        <span className={`oyiso-agent-q-indicator ${currentQ.multi_select ? 'is-check' : 'is-radio'}`} aria-hidden="true">
                                            {currentDraft.useCustom ? (currentQ.multi_select ? <Check size={11} strokeWidth={2.6} /> : <span className="oyiso-agent-q-dot" />) : null}
                                        </span>
                                        <span className="oyiso-agent-q-option-main">
                                            <span className="oyiso-agent-q-option-head">
                                                <span className="oyiso-agent-q-option-label">其他</span>
                                            </span>
                                        </span>
                                    </button>
                                    {currentDraft.useCustom ? (
                                        <div className="oyiso-agent-q-custom-box">
                                            <input
                                                ref={customInputRef}
                                                type="text"
                                                className="oyiso-agent-q-custom-input"
                                                data-agent-q-custom-input=""
                                                value={currentDraft.customText}
                                                maxLength={500}
                                                disabled={disabled}
                                                placeholder="输入你的自定义回答…"
                                                aria-label="自定义回答"
                                                onChange={event => {
                                                    const value = event.target.value;
                                                    updateDraft(currentQ.id, cur => ({ ...cur, useCustom: true, customText: value }));
                                                }}
                                                onKeyDown={event => {
                                                    if (event.key !== 'Enter' || event.isComposing) return;
                                                    event.preventDefault();
                                                    if (multiStep && safeStep < questions.length - 1 && isComplete(currentQ)) {
                                                        setStep(safeStep + 1);
                                                    } else if (allComplete) {
                                                        handleSubmit();
                                                    }
                                                }}
                                            />
                                        </div>
                                    ) : null}
                                </div>
                            ) : null}
                        </div>
                    </div>

                    <div className="oyiso-agent-change-footer oyiso-agent-q-footer">
                        <button
                            type="button"
                            className="oyiso-agent-q-skip"
                            disabled={disabled}
                            onClick={() => commands.answerQuestion(request.id, 'dismiss')}
                        >
                            {multiStep ? '全部跳过' : '跳过'}
                        </button>
                        <div className="oyiso-agent-q-footer-right">
                            {multiStep && safeStep > 0 ? (
                                <ProposalButton disabled={disabled} onClick={() => setStep(safeStep - 1)}>
                                    <ChevronLeft size={13} strokeWidth={2} aria-hidden="true" />
                                    上一题
                                </ProposalButton>
                            ) : null}
                            {multiStep && safeStep < questions.length - 1 ? (
                                <ProposalButton primary={currentDone} disabled={disabled} onClick={() => setStep(safeStep + 1)}>
                                    下一题
                                    <ChevronRight size={13} strokeWidth={2} aria-hidden="true" />
                                </ProposalButton>
                            ) : (
                                <ProposalButton primary loading={working} disabled={disabled || !allComplete} onClick={handleSubmit}>
                                    {working ? '提交中…' : '提交回答'}
                                </ProposalButton>
                            )}
                        </div>
                    </div>
                </>
            ) : request.status === 'answered' ? (
                <div className="oyiso-agent-change-body oyiso-agent-q-summary">
                    {answers.map((ans, idx) => (
                        <div key={ans.question_id || idx} className="oyiso-agent-q-summary-row">
                            <span className="oyiso-agent-q-summary-q">{ans.question}</span>
                            <div className="oyiso-agent-q-summary-chips">
                                {(ans.selected || []).map(label => (
                                    <span key={label} className="oyiso-agent-q-answer-chip">
                                        <Check size={11} strokeWidth={2.4} aria-hidden="true" />
                                        {label}
                                    </span>
                                ))}
                                {ans.custom_text ? (
                                    <span className="oyiso-agent-q-answer-chip is-custom">{ans.custom_text}</span>
                                ) : null}
                            </div>
                        </div>
                    ))}
                </div>
            ) : (
                <div className="oyiso-agent-change-body">
                    <p className="description oyiso-agent-q-dismissed">已跳过选择，可直接发消息继续对话。</p>
                </div>
            )}
        </Proposal>
    );
}

function groupCards(view, commands, messages) {
    const groups = new Map();
    const legacy = [];
    const product = view.changes.filter(change => !['superseded', 'cancelled'].includes(change.status));
    const contents = (view.run?.content_changes || []).filter(change => !['superseded', 'cancelled', 'dismissed'].includes(change.status));
    const latest = new Map();
    const historicalCandidate = change => !Number.isInteger(change.message_index) && change.post_id > 0 && change.kind !== 'draft';
    for (const change of contents) if (historicalCandidate(change)) latest.set(change.post_id, change);
    const history = [];
    const labels = { permission: '权限授权', question: '选择确认', product: product.some(change => change.type === 'trash') ? '商品操作' : '商品修改', content: '文章与页面', post_status: '发布与状态', menu: '导航菜单', mcp: '插件操作', orders: '订单修改' };
    const slots = new Map([...messages.querySelectorAll('[data-agent-message-index]')].map(row => [Number(row.dataset.agentMessageIndex), row.querySelector('[data-agent-proposal-mount]')]));
    function add(kind, item, Component) {
        const index = Number.isInteger(item.message_index) && view.run?.conversation[item.message_index]?.role === 'assistant' ? item.message_index : undefined;
        const element = <Component key={`${kind}:${item.id}`} change={item} index={index} view={view} commands={commands} />;
        const slot = slots.get(index);
        if (!slot && kind === 'content' && historicalCandidate(item) && latest.get(item.post_id) !== item && ['filled', 'applied', 'reverted'].includes(item.status)) {
            history.push(element);
            return;
        }
        let cards = legacy;
        if (slot) {
            if (!groups.has(slot)) groups.set(slot, { index, cards: [] });
            cards = groups.get(slot).cards;
        }
        cards.push({ kind, element });
    }
    for (const req of view.run?.permission_requests || []) {
        if (req.status !== 'cancelled') add('permission', req, PermissionCard);
    }
    for (const req of view.run?.question_requests || []) {
        if (req.status !== 'cancelled') add('question', req, QuestionCard);
    }
    for (const change of product) add('product', change, ProductCard);
    for (const change of contents) add('content', change, ContentCard);
    for (const action of view.run?.mcp_actions || []) {
        if (action.status !== 'cancelled') {
            const actionKind = action.orders ? 'orders' : action.menu_action ? 'menu' : action.post_status ? 'post_status' : 'mcp';
            add(actionKind, action, ToolCard);
        }
    }
    function cardGroup(cards, historical = []) {
        return Object.entries(labels).map(([kind, label]) => {
            const matches = cards.filter(card => card.kind === kind);
            if (!matches.length && (kind !== 'content' || !historical.length)) return null;
            return (
                <Fragment key={kind}>
                    {kind !== 'question' ? <h3 data-agent-change-heading={kind}>{label}</h3> : null}
                    {matches.map(card => card.element)}
                    {kind === 'content' && historical.length ? (
                        <SmoothDetails
                            key={view.run?.id}
                            className="oyiso-agent-change-history"
                            data-agent-content-history={view.run?.id}
                            summary={`历史方案（${historical.length}）`}
                        >
                            <div className="oyiso-agent-change-history-body">{historical}</div>
                        </SmoothDetails>
                    ) : null}
                </Fragment>
            );
        });
    }
    return (
        <>
            {cardGroup(legacy, history)}
            {[...groups].map(([slot, group]) => createPortal(<div className="oyiso-agent-message-changes" data-agent-message-changes>{cardGroup(group.cards)}</div>, slot, group.index))}
        </>
    );
}

export function mountProposals(container, messages, commands) {
    const root = createRoot(container);
    return view => {
        const cards = groupCards(view, commands, messages);
        flushSync(() => root.render(<AgentTooltipProvider>{cards}</AgentTooltipProvider>));
    };
}
