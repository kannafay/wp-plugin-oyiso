import { useEffect, useMemo, useRef, useState } from '@wordpress/element';
import { Dialog } from '@base-ui/react/dialog';
import {
    Clock,
    CornerDownLeft,
    FileText,
    LayoutGrid,
    Package,
    Search,
    SlidersHorizontal,
    Sparkles,
    Store,
    Wrench,
    X,
} from 'lucide-react';
import { SettingsTooltip } from './form-controls';
import { OverlayScrollBox } from './scrollbar';

const RECENT_STORAGE_KEY = 'oyiso_settings_search_recent_v1';
const MAX_RECENT_ITEMS = 4;
const MAX_PAGE_RESULTS = 6;
const MAX_SETTING_RESULTS = 30;

const CATEGORY_ICONS = {
    overview: LayoutGrid,
    shop: Store,
    content: FileText,
    'ai-agent': Sparkles,
    site: Wrench,
    plugin: Package,
};

const PAGE_EXTRA_KEYWORDS = {
    overview: 'overview 概览 首页 总览 状态 模块 提醒',
    'oyiso-general': 'general global settings theme accent color brand proxy ip cdn cloudflare admin bar cache clear debug uninstall 全局 常规 设置 主题色 强调色 品牌色 配色 代理 真实ip 顶部工具栏 缓存 清理 调试 日志 卸载',
    'rest-api': 'rest api wp-json settings 接口 文档 端点',
    'mcp-server': 'mcp server model context protocol claude cursor antigravity abilities 端点 外部 ai',
    'oyiso-backup': 'backup export import 备份 恢复 导出 导入 json 配置',
    'oyiso-update': 'update version changelog 检查更新 版本 更新日志',
    'ai-agent/agent-model': 'ai agent model provider api key openai claude gemini deepseek 模型 提供商 密钥 高级选项',
    'ai-agent/agent-tools': 'ai agent mcp tools permissions write 工具 权限 写操作 命名空间',
    'ai-agent/agent-records': 'ai agent records history chat 对话记录 历史 会话',
    'ai-agent/agent-files': 'ai agent files upload attachments 附件 文件 上传 预览',
    'shop/storefront-display': 'woocommerce swatches variation compliance age gate 18+ 21+ cookie gdpr 变体 色块 规格 合规 弹窗 年龄 验证 隐私 商品卡片 详情页',
    'shop/checkout-shipping': 'woocommerce checkout shipping maintenance 下单 结账 配送 运输 维护 弹窗',
    'shop/order-notifications': 'woocommerce order cart event notify telegram wecom email html 消息 通知 事件 订单 购物车 微信 企业微信 邮件 归档 截图',
    'plugin-extensions/woocommerce-product-table': 'woocommerce catalog product table variation split inline sku attributes 商品目录 商品信息表 变体 拆分 快捷属性 批量',
    'wp-optimize/security': 'security pingback xmlrpc file edit limit login checkout protection captcha turnstile register honeypot rate limit 安全 登录限制 注册 人机验证 验证码 防刷 蜜罐 保护',
    'wp-optimize/gutenberg-editor': 'gutenberg classic editor comments 区块 经典 编辑器 评论',
    'wp-optimize/wp-update': 'wordpress core plugin theme auto update 自动更新 屏蔽',
    'code-analytics/content-view-metrics': 'views analytics metrics 浏览量 统计',
    'code-analytics/custom-code': 'head footer html css js script 自定义代码 注入',
    'content/third-party': 'elementor seopress widgets archive 第三方 插件 扩展',
};

export function getSearchShortcutLabel() {
    if (typeof navigator === 'undefined') return 'Ctrl K';
    const platform = String(navigator.userAgentData?.platform || navigator.platform || navigator.userAgent || '');
    return /mac|iphone|ipad|ipod/i.test(platform) ? '⌘K' : 'Ctrl K';
}

function stripHtml(value) {
    if (!value || typeof value !== 'string') return '';
    return value
        .replace(/<[^>]*>/g, ' ')
        .replace(/&nbsp;/gi, ' ')
        .replace(/&amp;/gi, '&')
        .replace(/&lt;/gi, '<')
        .replace(/&gt;/gi, '>')
        .replace(/&quot;/gi, '"')
        .replace(/\s+/g, ' ')
        .trim();
}

function collectOptionText(field, seen = new Set()) {
    const labels = [];
    const extras = [];
    if (!field || typeof field !== 'object') return { labels, extras };

    const addLabel = raw => {
        const clean = stripHtml(String(raw ?? ''));
        if (!clean) return;
        const key = clean.toLowerCase();
        if (seen.has(key)) return;
        seen.add(key);
        labels.push(clean);
    };

    if (Array.isArray(field.tab_titles)) {
        for (const title of field.tab_titles) addLabel(title);
    }

    if (field.options && typeof field.options === 'object') {
        const entries = Array.isArray(field.options)
            ? field.options.map((opt, idx) => [String(idx), opt])
            : Object.entries(field.options);
        for (const [optKey, optVal] of entries) {
            if (typeof optVal === 'string') {
                addLabel(optVal);
            } else if (optVal && typeof optVal === 'object') {
                addLabel(optVal.label ?? optVal.title ?? optVal.name ?? '');
                if (optVal.desc) extras.push(stripHtml(String(optVal.desc)));
            }
            if (optKey && !/^\d+$/.test(optKey) && optKey.length > 1) {
                extras.push(optKey.replace(/[_-]+/g, ' '));
            }
        }
    }

    if (Array.isArray(field.fields)) {
        for (const child of field.fields) {
            if (!child || typeof child !== 'object') continue;
            if (child.title) addLabel(child.title);
            if (child.label) extras.push(stripHtml(String(child.label)));
            if (child.desc) extras.push(stripHtml(String(child.desc)));
            const nested = collectOptionText(child, seen);
            for (const item of nested.labels) labels.push(item);
            for (const item of nested.extras) extras.push(item);
        }
    }

    return { labels, extras };
}

function directChild(parent, selector) {
    if (!parent) return null;
    for (const child of parent.children) {
        if (child.matches(selector)) return child;
    }
    return null;
}

function rowTitleText(row) {
    if (!row) return '';
    if (row.classList.contains('oyiso-setting-has-config')) {
        const head = directChild(row, '.oyiso-setting-config-head');
        const titleBox = directChild(head, '.oyiso-setting-title');
        return stripHtml(titleBox?.textContent || '');
    }
    const titleBox = directChild(row, '.oyiso-setting-title');
    return stripHtml(titleBox?.textContent || '');
}

function resolveAncestors(row, section, tabsByKey, fieldByKey, pageTitle, selfTitle) {
    const chain = [];
    let node = row.parentElement;
    while (node && node !== section) {
        if (node.classList?.contains('oyiso-settings-tab-content') && node.dataset?.settingsTab) {
            const tabKey = node.dataset.settingsTab;
            const tabIndex = Number(node.dataset.tabIndex);
            const tabTitle = tabsByKey.get(tabKey)?.[tabIndex]
                || fieldByKey.get(tabKey)?.tab_titles?.[tabIndex]
                || '';
            if (tabTitle) chain.push(stripHtml(tabTitle));
        } else if (node.id === 'oyiso-agent-advanced-fields') {
            chain.push('高级选项');
        } else if (node.classList?.contains('oyiso-setting') && node !== row) {
            const title = rowTitleText(node);
            if (title) chain.push(title);
        }
        node = node.parentElement;
    }

    chain.reverse();
    const deduped = [];
    for (const label of chain) {
        if (!label || label === pageTitle || label === selfTitle) continue;
        if (deduped[deduped.length - 1] === label) continue;
        deduped.push(label);
    }
    return deduped;
}

function makeSearchEntry(entry) {
    const pathText = entry.path.join(' › ');
    const optionsJoined = (entry.optionLabels || []).join(' ');
    const titleLower = entry.title.toLowerCase();
    const pathLower = pathText.toLowerCase();
    const categoryLower = (entry.category || '').toLowerCase();
    const summaryLower = (entry.summary || '').toLowerCase();
    const optionsLower = optionsJoined.toLowerCase();
    const keywordsLower = (entry.keywords || '').toLowerCase();
    const haystack = [titleLower, pathLower, categoryLower, summaryLower, optionsLower, keywordsLower]
        .filter(Boolean)
        .join(' ');

    return {
        ...entry,
        pathText,
        titleLower,
        pathLower,
        categoryLower,
        summaryLower,
        optionsLower,
        keywordsLower,
        haystack,
    };
}

export function buildSearchIndex({ allLinks, pages, overview, fields = [], tabs = [] }) {
    const fieldByKey = new Map();
    for (const field of fields) {
        if (field?.key) fieldByKey.set(field.key, field);
    }
    const tabsByKey = new Map();
    for (const tab of tabs) {
        if (tab?.key && Array.isArray(tab.titles)) tabsByKey.set(tab.key, tab.titles);
    }

    const entries = [];
    const seenIds = new Set();

    const pushUnique = raw => {
        if (!raw || !raw.title) return;
        let id = raw.id;
        if (seenIds.has(id)) {
            let suffix = 2;
            while (seenIds.has(`${id}#${suffix}`)) suffix++;
            id = `${id}#${suffix}`;
        }
        seenIds.add(id);
        entries.push(makeSearchEntry({ ...raw, id }));
    };

    if (overview) {
        pushUnique({
            id: 'page:overview',
            kind: 'page',
            sectionId: 'overview',
            categoryId: 'overview',
            category: '',
            title: '概览',
            path: [],
            summary: '',
            optionLabels: [],
            keywords: PAGE_EXTRA_KEYWORDS.overview,
        });
    }

    for (const page of allLinks) {
        const section = pages.get(page.id);
        const headings = section
            ? [...section.querySelectorAll('.oyiso-settings-heading')].map(el => stripHtml(el.textContent || '')).filter(Boolean)
            : [];

        pushUnique({
            id: `page:${page.id}`,
            kind: 'page',
            sectionId: page.id,
            categoryId: page.categoryId || '',
            category: page.category || '',
            title: page.title,
            path: page.category ? [page.category] : [],
            summary: '',
            optionLabels: [],
            keywords: [
                page.id.replace(/[\/_-]+/g, ' '),
                PAGE_EXTRA_KEYWORDS[page.id] || '',
                ...headings,
            ].filter(Boolean).join(' '),
        });

        if (!section) continue;

        const rows = section.querySelectorAll('.oyiso-setting');
        for (const row of rows) {
            if (row.classList.contains('hidden') || row.hasAttribute('hidden') || row.closest('.hidden')) continue;
            if (row.closest('.oyiso-setting-group-item')) continue;

            const isModule = row.classList.contains('oyiso-setting-has-config');
            const head = isModule ? directChild(row, '.oyiso-setting-config-head') : null;
            const title = rowTitleText(row);
            if (!title) continue;

            const bodyContainer = isModule
                ? directChild(head, '.oyiso-setting-body')
                : directChild(row, '.oyiso-setting-body');

            const controlHost = bodyContainer
                ? [...bodyContainer.querySelectorAll('[data-setting-control]')].find(el => el.closest('.oyiso-setting') === row) || null
                : null;
            const controlKey = controlHost?.dataset?.settingControl || '';
            const field = controlKey ? fieldByKey.get(controlKey) : null;

            const descEl = directChild(bodyContainer, '.oyiso-setting-description');
            const labelText = stripHtml(field?.label || '');
            const descText = stripHtml(descEl?.textContent || field?.desc || '');
            const summaryParts = [];
            if (labelText) summaryParts.push(labelText);
            if (descText && descText !== labelText) summaryParts.push(descText);
            const summary = summaryParts.join(' ');

            const { labels: optionLabels, extras: optionExtras } = collectOptionText(field);
            const ancestors = resolveAncestors(row, section, tabsByKey, fieldByKey, page.title, title);
            const path = ancestors.length > 0
                ? [page.title, ...ancestors]
                : (page.category ? [page.category, page.title] : [page.title]);

            const settingId = row.dataset.settingId || field?.id || '';
            const stableId = settingId
                ? `setting:${page.id}:${settingId}`
                : (controlKey ? `setting:${page.id}:${controlKey}` : `setting:${page.id}:${title}`);

            const idKeywords = [
                settingId.replace(/[_\-.]+/g, ' '),
                field?.name ? String(field.name).replace(/[\[\]_\-.]+/g, ' ') : '',
                ...optionExtras,
            ].filter(Boolean).join(' ');

            pushUnique({
                id: stableId,
                kind: 'setting',
                isModule,
                sectionId: page.id,
                categoryId: page.categoryId || '',
                category: page.category || '',
                title,
                path,
                summary,
                optionLabels,
                keywords: idKeywords,
                controlKey,
                settingId,
                row,
            });
        }
    }

    return entries;
}

function buildSnippet(item, tokens) {
    const uncovered = tokens.filter(token => !item.titleLower.includes(token) && !item.pathLower.includes(token));
    if (uncovered.length === 0) return '';

    if (item.optionLabels?.length) {
        const matchedOptions = item.optionLabels.filter(opt => {
            const lower = opt.toLowerCase();
            return uncovered.some(token => lower.includes(token));
        });
        if (matchedOptions.length > 0) {
            return `选项：${matchedOptions.slice(0, 3).join(' / ')}`;
        }
    }

    if (item.summary) {
        const lower = item.summaryLower;
        let hitIndex = -1;
        for (const token of uncovered) {
            const idx = lower.indexOf(token);
            if (idx >= 0 && (hitIndex === -1 || idx < hitIndex)) {
                hitIndex = idx;
            }
        }
        if (hitIndex >= 0) {
            const maxLen = 62;
            if (item.summary.length <= maxLen) return item.summary;
            const start = Math.max(0, hitIndex - 16);
            const end = Math.min(item.summary.length, start + maxLen);
            const prefix = start > 0 ? '…' : '';
            const suffix = end < item.summary.length ? '…' : '';
            return prefix + item.summary.slice(start, end).trim() + suffix;
        }
    }

    return '';
}

function scoreEntry(item, normalizedQuery, tokens) {
    let score = 0;

    if (item.titleLower === normalizedQuery) {
        score += 1000;
    } else if (item.titleLower.startsWith(normalizedQuery)) {
        score += 620;
    } else if (item.titleLower.includes(normalizedQuery)) {
        score += 430;
    } else if (tokens.every(token => item.titleLower.includes(token))) {
        score += 320;
    }

    for (const token of tokens) {
        if (item.titleLower.startsWith(token)) {
            score += 130;
        } else if (item.titleLower.includes(token)) {
            score += 95;
        } else if (item.pathLower.includes(token) || item.categoryLower.includes(token)) {
            score += 48;
        } else if (item.optionsLower.includes(token)) {
            score += 42;
        } else if (item.summaryLower.includes(token)) {
            score += 30;
        } else if (item.keywordsLower.includes(token)) {
            score += 22;
        }
    }

    if (item.kind === 'page' && item.titleLower.includes(normalizedQuery)) {
        score += 40;
    }
    if (item.isModule && item.titleLower.includes(normalizedQuery)) {
        score += 24;
    }

    return score;
}

export function searchSettingsIndex(index, rawQuery) {
    const normalized = String(rawQuery || '').trim().toLowerCase().replace(/\s+/g, ' ');
    const tokens = normalized ? normalized.split(' ').filter(Boolean) : [];
    if (tokens.length === 0) {
        return { tokens: [], groups: [], flat: [], totalCount: 0 };
    }

    const pageMatches = [];
    const settingMatches = [];

    for (const item of index) {
        if (!tokens.every(token => item.haystack.includes(token))) continue;
        const score = scoreEntry(item, normalized, tokens);
        const entry = { item, score, snippet: buildSnippet(item, tokens) };
        if (item.kind === 'page') {
            pageMatches.push(entry);
        } else {
            settingMatches.push(entry);
        }
    }

    const byScore = (a, b) => b.score - a.score || a.item.title.length - b.item.title.length;
    pageMatches.sort(byScore);
    settingMatches.sort(byScore);

    const topPages = pageMatches.slice(0, MAX_PAGE_RESULTS);
    const topSettings = settingMatches.slice(0, MAX_SETTING_RESULTS);
    const totalCount = pageMatches.length + settingMatches.length;

    const groups = [];
    const pagesFirst = topPages.length > 0 && (
        topSettings.length === 0 || topPages[0].score >= topSettings[0].score
    );

    const pushPages = () => {
        if (topPages.length > 0) {
            groups.push({
                id: 'pages',
                label: '页面',
                entries: topPages.map(match => ({ ...match, rowKey: `page:${match.item.id}` })),
            });
        }
    };
    const pushSettings = () => {
        if (topSettings.length > 0) {
            groups.push({
                id: 'settings',
                label: '设置项',
                entries: topSettings.map(match => ({ ...match, rowKey: `setting:${match.item.id}` })),
            });
        }
    };

    if (pagesFirst) {
        pushPages();
        pushSettings();
    } else {
        pushSettings();
        pushPages();
    }

    const flat = groups.flatMap(group => group.entries);
    return { tokens, groups, flat, totalCount };
}

function readRecentIds() {
    try {
        const raw = window.localStorage?.getItem(RECENT_STORAGE_KEY);
        if (!raw) return [];
        const parsed = JSON.parse(raw);
        return Array.isArray(parsed) ? parsed.filter(id => typeof id === 'string' && id) : [];
    } catch {
        return [];
    }
}

function writeRecentIds(ids) {
    try {
        window.localStorage?.setItem(RECENT_STORAGE_KEY, JSON.stringify(ids.slice(0, MAX_RECENT_ITEMS)));
    } catch { /* ignore storage quota or private mode */ }
}

function escapeRegExp(value) {
    return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function HighlightText({ text, tokens }) {
    if (!text || !tokens?.length) return text || null;
    const unique = [...new Set(tokens.filter(Boolean))].sort((a, b) => b.length - a.length);
    if (unique.length === 0) return text;
    const regex = new RegExp(`(${unique.map(escapeRegExp).join('|')})`, 'gi');
    const parts = String(text).split(regex);
    if (parts.length <= 1) return text;

    return parts.map((part, idx) => (
        idx % 2 === 1
            ? <mark key={idx} className="oyiso-command-mark">{part}</mark>
            : part
    ));
}

function ResultIcon({ item, isRecent }) {
    if (isRecent) {
        return <Clock size={14} strokeWidth={1.85} aria-hidden="true" />;
    }
    if (item.kind === 'page') {
        const Icon = CATEGORY_ICONS[item.categoryId] || Package;
        return <Icon size={15} strokeWidth={1.85} aria-hidden="true" />;
    }
    return <SlidersHorizontal size={14} strokeWidth={1.85} aria-hidden="true" />;
}

export function SettingsCommandPalette({
    open,
    onOpenChange,
    items,
    activeSection,
    dirtyKeys,
    onSelect,
}) {
    const [query, setQuery] = useState('');
    const [activeIndex, setActiveIndex] = useState(0);
    const [recentIds, setRecentIds] = useState(() => readRecentIds());
    const inputRef = useRef(null);
    const optionRefs = useRef(new Map());
    const keyboardNavRef = useRef(false);

    const itemById = useMemo(() => {
        const map = new Map();
        for (const item of items) map.set(item.id, item);
        return map;
    }, [items]);

    const { tokens, groups, flat, totalCount } = useMemo(() => {
        if (query.trim()) {
            return searchSettingsIndex(items, query);
        }

        const defaultGroups = [];
        const recentEntries = recentIds
            .map(id => itemById.get(id))
            .filter(Boolean)
            .slice(0, MAX_RECENT_ITEMS)
            .map(item => ({ item, snippet: '', isRecent: true, rowKey: `recent:${item.id}` }));

        if (recentEntries.length > 0) {
            defaultGroups.push({
                id: 'recent',
                label: '最近定位',
                clearable: true,
                entries: recentEntries,
            });
        }

        const pageEntries = items
            .filter(item => item.kind === 'page')
            .map(item => ({ item, snippet: '', isRecent: false, rowKey: `nav:${item.id}` }));

        if (pageEntries.length > 0) {
            defaultGroups.push({
                id: 'pages',
                label: '页面导航',
                entries: pageEntries,
            });
        }

        return {
            tokens: [],
            groups: defaultGroups,
            flat: defaultGroups.flatMap(group => group.entries),
            totalCount: 0,
        };
    }, [itemById, items, query, recentIds]);

    useEffect(() => {
        if (open) {
            setQuery('');
            setActiveIndex(0);
            setRecentIds(readRecentIds());
            keyboardNavRef.current = false;
        }
    }, [open]);

    useEffect(() => {
        setActiveIndex(0);
    }, [query]);

    useEffect(() => {
        if (activeIndex >= flat.length && flat.length > 0) {
            setActiveIndex(flat.length - 1);
        }
    }, [activeIndex, flat.length]);

    useEffect(() => {
        if (!open || !keyboardNavRef.current) return;
        const currentEntry = flat[activeIndex];
        if (!currentEntry) return;
        const el = optionRefs.current.get(currentEntry.rowKey);
        el?.scrollIntoView?.({ block: 'nearest' });
    }, [activeIndex, flat, open]);

    function commitSelect(entry) {
        if (!entry?.item) return;
        const item = entry.item;
        const nextRecent = [item.id, ...recentIds.filter(id => id !== item.id)].slice(0, MAX_RECENT_ITEMS);
        setRecentIds(nextRecent);
        writeRecentIds(nextRecent);
        onOpenChange(false);
        onSelect(item);
    }

    function clearRecent() {
        setRecentIds([]);
        writeRecentIds([]);
        inputRef.current?.focus();
    }

    function handleKeyDown(event) {
        const composing = Boolean(event.nativeEvent?.isComposing || event.isComposing || event.keyCode === 229);
        if (composing) {
            if (event.key === 'Escape') event.stopPropagation();
            return;
        }

        if (event.key === 'ArrowDown') {
            if (flat.length === 0) return;
            event.preventDefault();
            keyboardNavRef.current = true;
            setActiveIndex(prev => (prev + 1) % flat.length);
            return;
        }
        if (event.key === 'ArrowUp') {
            if (flat.length === 0) return;
            event.preventDefault();
            keyboardNavRef.current = true;
            setActiveIndex(prev => (prev - 1 + flat.length) % flat.length);
            return;
        }
        if (event.key === 'Enter') {
            if (flat.length === 0) return;
            event.preventDefault();
            commitSelect(flat[activeIndex] || flat[0]);
        }
    }

    const activeEntry = flat[activeIndex] || null;
    const activeOptionId = activeEntry ? `oyiso-cmd-opt-${activeIndex}` : undefined;
    const hasQuery = query.trim().length > 0;
    let runningIndex = -1;

    return (
        <Dialog.Root open={open} onOpenChange={onOpenChange}>
            <Dialog.Portal>
                <Dialog.Backdrop className="oyiso-settings-dialog-backdrop oyiso-command-backdrop" />
                <Dialog.Popup
                    className="oyiso-settings-dialog oyiso-command-dialog"
                    initialFocus={inputRef}
                    aria-label="快速搜索设置"
                >
                    <Dialog.Title className="screen-reader-text">快速搜索设置</Dialog.Title>
                    <div className="oyiso-command-header">
                        <Search size={16} strokeWidth={2} className="oyiso-command-search-icon" aria-hidden="true" />
                        <input
                            ref={inputRef}
                            type="text"
                            className="oyiso-command-input"
                            role="combobox"
                            aria-expanded="true"
                            aria-autocomplete="list"
                            aria-controls="oyiso-command-listbox"
                            aria-activedescendant={activeOptionId}
                            aria-label="搜索页面或设置项"
                            placeholder="搜索页面或设置项…"
                            autoComplete="off"
                            spellCheck={false}
                            value={query}
                            onChange={event => {
                                keyboardNavRef.current = false;
                                setQuery(event.target.value);
                            }}
                            onKeyDown={handleKeyDown}
                        />
                        {query ? (
                            <button
                                type="button"
                                className="oyiso-command-clear"
                                aria-label="清除搜索"
                                onClick={() => {
                                    setQuery('');
                                    inputRef.current?.focus();
                                }}
                            >
                                <X size={14} strokeWidth={2} aria-hidden="true" />
                            </button>
                        ) : null}
                        <Dialog.Close className="oyiso-command-esc" aria-label="关闭搜索">
                            Esc
                        </Dialog.Close>
                    </div>

                    <OverlayScrollBox
                        className="oyiso-command-scroll"
                        viewportClassName="oyiso-command-scroll-viewport"
                        contentClassName="oyiso-command-scroll-content"
                    >
                        {flat.length > 0 ? (
                            <div id="oyiso-command-listbox" role="listbox" aria-label="搜索结果">
                                {groups.map(group => (
                                    <div key={group.id} className="oyiso-command-group" role="group" aria-label={group.label}>
                                        <div className="oyiso-command-group-head">
                                            <span className="oyiso-command-group-label">{group.label}</span>
                                            {group.clearable ? (
                                                <button
                                                    type="button"
                                                    className="oyiso-command-group-action"
                                                    onClick={clearRecent}
                                                >
                                                    清除
                                                </button>
                                            ) : null}
                                        </div>
                                        {group.entries.map(entry => {
                                            runningIndex++;
                                            const itemIndex = runningIndex;
                                            const isActive = itemIndex === activeIndex;
                                            const item = entry.item;
                                            const isCurrentPage = item.kind === 'page' && item.sectionId === activeSection;
                                            const isDirty = Boolean(
                                                dirtyKeys?.size
                                                && ((item.controlKey && dirtyKeys.has(item.controlKey))
                                                    || (item.settingId && dirtyKeys.has(item.settingId)))
                                            );
                                            return (
                                                <button
                                                    key={entry.rowKey}
                                                    id={`oyiso-cmd-opt-${itemIndex}`}
                                                    ref={node => {
                                                        if (node) optionRefs.current.set(entry.rowKey, node);
                                                        else optionRefs.current.delete(entry.rowKey);
                                                    }}
                                                    type="button"
                                                    role="option"
                                                    tabIndex={-1}
                                                    aria-selected={isActive}
                                                    data-highlighted={isActive || undefined}
                                                    data-current={isCurrentPage || undefined}
                                                    data-search-kind={item.kind}
                                                    data-section-id={item.sectionId}
                                                    className="oyiso-command-item"
                                                    onPointerMove={() => {
                                                        keyboardNavRef.current = false;
                                                        if (activeIndex !== itemIndex) setActiveIndex(itemIndex);
                                                    }}
                                                    onClick={() => commitSelect(entry)}
                                                >
                                                    <span className="oyiso-command-item-icon" data-kind={item.kind}>
                                                        <ResultIcon item={item} isRecent={entry.isRecent} />
                                                    </span>
                                                    <span className="oyiso-command-item-body">
                                                        <span className="oyiso-command-item-row">
                                                            <span className="oyiso-command-item-title">
                                                                <HighlightText text={item.title} tokens={tokens} />
                                                                {isDirty ? (
                                                                    <SettingsTooltip content="有未保存更改">
                                                                        <span className="oyiso-command-dirty-dot" aria-label="有未保存更改" />
                                                                    </SettingsTooltip>
                                                                ) : null}
                                                            </span>
                                                            {item.pathText ? (
                                                                <span className="oyiso-command-item-path">
                                                                    <HighlightText text={item.pathText} tokens={tokens} />
                                                                </span>
                                                            ) : isCurrentPage ? (
                                                                <span className="oyiso-command-item-path">当前页</span>
                                                            ) : null}
                                                        </span>
                                                        {entry.snippet ? (
                                                            <span className="oyiso-command-item-snippet">
                                                                <HighlightText text={entry.snippet} tokens={tokens} />
                                                            </span>
                                                        ) : null}
                                                    </span>
                                                    <span className="oyiso-command-item-enter" aria-hidden="true">
                                                        <CornerDownLeft size={13} strokeWidth={1.9} />
                                                    </span>
                                                </button>
                                            );
                                        })}
                                    </div>
                                ))}
                            </div>
                        ) : hasQuery ? (
                            <div className="oyiso-command-empty" role="status">
                                <Search size={20} strokeWidth={1.6} aria-hidden="true" />
                                <span>未找到与「{query.trim()}」匹配的设置项</span>
                                <button
                                    type="button"
                                    className="oyiso-command-empty-reset"
                                    onClick={() => {
                                        setQuery('');
                                        inputRef.current?.focus();
                                    }}
                                >
                                    清除搜索
                                </button>
                            </div>
                        ) : null}
                    </OverlayScrollBox>

                    <div className="oyiso-command-footer">
                        <div className="oyiso-command-hints" aria-hidden="true">
                            <span><kbd>↑</kbd><kbd>↓</kbd> 选择</span>
                            <span><kbd>↵</kbd> 定位</span>
                            <span><kbd>Esc</kbd> 关闭</span>
                        </div>
                        {hasQuery && totalCount > 0 ? (
                            <span className="oyiso-command-count">共 {totalCount} 项</span>
                        ) : null}
                    </div>
                </Dialog.Popup>
            </Dialog.Portal>
        </Dialog.Root>
    );
}
