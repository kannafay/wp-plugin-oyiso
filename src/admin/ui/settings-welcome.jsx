import { useEffect, useMemo, useRef, useState } from '@wordpress/element';
import { createPortal } from 'react-dom';
import { Switch } from '@base-ui/react/switch';
import {
    ArrowLeft,
    ArrowRight,
    BadgeCheck,
    BarChart3,
    Blocks,
    Check,
    FileEdit,
    FileText,
    Globe,
    KeyRound,
    Layers,
    Loader2,
    Palette,
    RefreshCw,
    ShieldAlert,
    ShieldCheck,
    ShoppingBag,
    SkipForward,
    SlidersHorizontal,
    Sparkles,
    Split,
    Store,
    Table2,
    UserCheck,
    Wrench,
} from 'lucide-react';
import { OverlayScrollBox } from './scrollbar';
import { OyisoBrandIcon } from './brand-icon';

const QUICK_OP_KEYS = [
    'oyiso_wc_quick_attributes_enabled',
    'oyiso_wc_variation_inline_enabled',
    'oyiso_wc_variation_image_match_enabled',
    'oyiso_wc_variation_sku_batch_enabled',
    'oyiso_wc_variation_inline_unlimited_pagination',
];

function buildCatalog({ hasWooCommerce, hasElementor, hasSeopress }) {
    const viewColumnKeys = hasWooCommerce
        ? [
            'oyiso_content_view_metrics_post_show_column',
            'oyiso_content_view_metrics_product_show_column',
            'oyiso_content_view_metrics_page_show_column',
        ]
        : [
            'oyiso_content_view_metrics_post_show_column',
            'oyiso_content_view_metrics_page_show_column',
        ];

    const groups = [];

    if (hasWooCommerce) {
        groups.push({
            id: 'shop',
            title: '店铺效率',
            items: [
                {
                    key: 'wc_swatches',
                    title: '变体色块与选规格',
                    desc: '详情页与商品卡片自适应色块选规格及快捷加购',
                    icon: Palette,
                    read: cur => ({ on: Boolean(cur.oyiso_wc_variation_swatches_enabled), partial: false }),
                    write: (out, enabled) => {
                        out.oyiso_wc_variation_swatches_enabled = enabled ? '1' : '0';
                    },
                },
                {
                    key: 'wc_post_cards',
                    title: '文章商品卡片',
                    desc: '在文章正文中插入商品推荐卡片并支持直接加购',
                    icon: ShoppingBag,
                    read: cur => ({ on: Boolean(cur.oyiso_wc_post_product_cards_enabled), partial: false }),
                    write: (out, enabled) => {
                        out.oyiso_wc_post_product_cards_enabled = enabled ? '1' : '0';
                    },
                },
                {
                    key: 'wc_variation_ops',
                    title: '变体快捷运维',
                    desc: '快速属性、行内编辑、封面匹配、批量工具与不分页加载',
                    icon: Layers,
                    read: cur => {
                        const map = cur.oyiso_wc_variation_quick_ops || {};
                        const count = QUICK_OP_KEYS.filter(key => Boolean(map[key])).length;
                        return { on: count === QUICK_OP_KEYS.length, partial: count > 0 && count < QUICK_OP_KEYS.length };
                    },
                    write: (out, enabled) => {
                        out.oyiso_wc_variation_quick_ops = Object.fromEntries(
                            QUICK_OP_KEYS.map(key => [key, enabled ? '1' : '0'])
                        );
                    },
                },
                {
                    key: 'wc_variation_split',
                    title: '变体拆分',
                    desc: '在商品列表批量将可变商品拆分为独立简单商品',
                    icon: Split,
                    read: cur => ({ on: Boolean(cur.oyiso_wc_variation_split_enabled), partial: false }),
                    write: (out, enabled) => {
                        out.oyiso_wc_variation_split_enabled = enabled ? '1' : '0';
                    },
                },
                {
                    key: 'wc_product_table',
                    title: '商品目录',
                    desc: '独立页面统一查看、导入、复制与导出全站商品数据',
                    icon: Table2,
                    read: cur => ({ on: Boolean(cur.oyiso_wc_product_table_enabled), partial: false }),
                    write: (out, enabled) => {
                        out.oyiso_wc_product_table_enabled = enabled ? '1' : '0';
                    },
                },
                {
                    key: 'wc_checkout_guard',
                    title: '结账恶意输入拦截',
                    desc: '拦截结账表单脚本注入与异常字符输入',
                    icon: ShieldAlert,
                    read: cur => ({ on: Boolean(cur['opt-checkout-input-protection']), partial: false }),
                    write: (out, enabled) => {
                        out['opt-checkout-input-protection'] = enabled ? '1' : '0';
                    },
                },
            ],
        });
    }

    groups.push({
        id: 'site',
        title: '安全与维护',
        items: [
            {
                key: 'security_baseline',
                title: '基础安全加固',
                desc: '禁用 Pingback、XML-RPC 与后台文件在线编辑',
                icon: ShieldCheck,
                read: cur => {
                    const keys = ['opt-disable-pingback', 'opt-disable-xmlrpc', 'opt-disable-file-edit'];
                    const count = keys.filter(key => Boolean(cur[key])).length;
                    return { on: count === keys.length, partial: count > 0 && count < keys.length };
                },
                write: (out, enabled) => {
                    const flag = enabled ? '1' : '0';
                    out['opt-disable-pingback'] = flag;
                    out['opt-disable-xmlrpc'] = flag;
                    out['opt-disable-file-edit'] = flag;
                },
            },
            {
                key: 'security_login_limit',
                title: '登录尝试限制',
                desc: '同一 IP 连续登录失败自动触发临时锁定',
                icon: KeyRound,
                read: cur => ({ on: Boolean(cur['opt-limit-login']), partial: false }),
                write: (out, enabled) => {
                    out['opt-limit-login'] = enabled ? '1' : '0';
                },
            },
            {
                key: 'security_reg_captcha',
                title: '注册人机验证',
                desc: '拦截批量垃圾注册，内置点击/滑块/验证码与 Turnstile',
                icon: UserCheck,
                read: cur => ({ on: Boolean(cur['opt-registration-captcha']), partial: false }),
                write: (out, enabled) => {
                    out['opt-registration-captcha'] = enabled ? '1' : '0';
                },
            },
            {
                key: 'compliance_popup',
                title: '网站合规弹窗',
                desc: '向首次访客展示年龄验证或 Cookie 隐私同意弹窗',
                icon: BadgeCheck,
                read: cur => ({ on: Boolean(cur.oyiso_compliance_popup_enabled), partial: false }),
                write: (out, enabled) => {
                    out.oyiso_compliance_popup_enabled = enabled ? '1' : '0';
                },
            },
            {
                key: 'wp_auto_updates',
                title: '屏蔽自动更新',
                desc: '关闭核心、插件与主题自动更新及后台提醒',
                icon: RefreshCw,
                read: cur => {
                    const keys = ['opt-ban-wp-core-auto-update', 'opt-ban-wp-plugin-auto-update', 'opt-ban-wp-theme-auto-update'];
                    const count = keys.filter(key => Boolean(cur[key])).length;
                    return { on: count === keys.length, partial: count > 0 && count < keys.length };
                },
                write: (out, enabled) => {
                    const flag = enabled ? '1' : '0';
                    out['opt-ban-wp-core-auto-update'] = flag;
                    out['opt-ban-wp-plugin-auto-update'] = flag;
                    out['opt-ban-wp-theme-auto-update'] = flag;
                },
            },
        ],
    });

    const contentItems = [
        {
            key: 'oyiso_editor',
            title: '启用橘子编辑器',
            desc: '文章与页面使用轻量富文本编辑器（支持随时切换区块或经典模式）',
            icon: FileEdit,
            read: cur => {
                const postMode = cur['opt-editor-post'] || (cur['opt-gutenberg-post'] ? 'classic' : 'block');
                const pageMode = cur['opt-editor-page'] || (cur['opt-gutenberg-page'] ? 'classic' : 'block');
                const count = (postMode === 'oyiso' ? 1 : 0) + (pageMode === 'oyiso' ? 1 : 0);
                return { on: count === 2, partial: count === 1 };
            },
            write: (out, enabled) => {
                const mode = enabled ? 'oyiso' : 'block';
                out['opt-editor-post'] = mode;
                out['opt-editor-page'] = mode;
            },
        },
        {
            key: 'view_metrics_columns',
            title: '后台浏览量列表列',
            desc: hasWooCommerce ? '在文章、商品与页面列表直接展示访问量' : '在文章与页面列表直接展示访问量',
            icon: BarChart3,
            read: cur => {
                const map = cur.oyiso_content_view_metrics_options || {};
                const count = viewColumnKeys.filter(key => Boolean(map[key])).length;
                return { on: count === viewColumnKeys.length, partial: count > 0 && count < viewColumnKeys.length };
            },
            write: (out, enabled) => {
                out.oyiso_content_view_metrics_options = Object.fromEntries(
                    viewColumnKeys.map(key => [key, enabled ? '1' : '0'])
                );
            },
        },
    ];

    if (hasElementor) {
        contentItems.push({
            key: 'elementor_widgets',
            title: 'Elementor 小部件',
            desc: '在 Elementor 注册信息卡片、优惠券展示与抽奖等扩展组件',
            icon: Blocks,
            read: cur => ({ on: Boolean(cur['opt-elementor-widgets']), partial: false }),
            write: (out, enabled) => {
                out['opt-elementor-widgets'] = enabled ? '1' : '0';
            },
        });
    }

    if (hasSeopress) {
        contentItems.push({
            key: 'seopress_archive_dedup',
            title: 'SEOPress 站点地图归档去重',
            desc: '移除文章与商品 XML 站点地图中重复的 Blog、Shop 归档链接',
            icon: Globe,
            read: cur => ({ on: Boolean(cur.oyiso_seopress_remove_archive_links), partial: false }),
            write: (out, enabled) => {
                out.oyiso_seopress_remove_archive_links = enabled ? '1' : '0';
            },
        });
    }

    contentItems.push({
        key: 'ai_agent',
        title: 'AI 助手',
        desc: '通过对话查询站内数据并辅助运营，默认只读权限',
        icon: Sparkles,
        read: cur => ({ on: Boolean(cur.agent_enabled), partial: false }),
        write: (out, enabled) => {
            out.agent_enabled = enabled ? '1' : '0';
        },
    });

    groups.push({
        id: 'content',
        title: '内容与助手',
        items: contentItems,
    });

    return groups;
}

function buildPresets(hasWooCommerce) {
    if (hasWooCommerce) {
        return [
            {
                id: 'commerce',
                label: '电商推荐',
                keys: [
                    'wc_swatches',
                    'wc_post_cards',
                    'wc_variation_ops',
                    'wc_product_table',
                    'wc_checkout_guard',
                    'security_baseline',
                    'security_login_limit',
                    'security_reg_captcha',
                ],
            },
            {
                id: 'security',
                label: '安全精简',
                keys: ['security_baseline', 'security_login_limit', 'security_reg_captcha', 'wp_auto_updates'],
            },
        ];
    }
    return [
        {
            id: 'security',
            label: '推荐安全',
            keys: ['security_baseline', 'security_login_limit', 'security_reg_captcha', 'wp_auto_updates'],
        },
        {
            id: 'content',
            label: '精简内容',
            keys: ['security_baseline', 'oyiso_editor', 'view_metrics_columns'],
        },
    ];
}

function buildCapabilities(hasWooCommerce, menu) {
    const ids = new Set((menu || []).map(group => group.id));
    const list = [];
    if (hasWooCommerce || ids.has('shop')) {
        list.push({
            id: 'shop',
            icon: Store,
            title: '店铺管理',
            summary: '变体色块、文章商品卡片、商品目录、结账表单定制与消息通知',
        });
    }
    if (ids.size === 0 || ids.has('content')) {
        list.push({
            id: 'content',
            icon: FileText,
            title: '内容与扩展',
            summary: '橘子/经典编辑器、评论防护、浏览量统计与第三方扩展',
        });
    }
    if (ids.size === 0 || ids.has('ai-agent')) {
        list.push({
            id: 'ai-agent',
            icon: Sparkles,
            title: 'AI 助手',
            summary: '站内数据对话查询、写作辅助与细粒度写权限',
        });
    }
    if (ids.size === 0 || ids.has('site')) {
        list.push({
            id: 'site',
            icon: Wrench,
            title: '站点维护',
            summary: '安全防护、注册人机验证、自动更新控制与多文件代码注入',
        });
    }
    if (ids.size === 0 || ids.has('plugin')) {
        list.push({
            id: 'plugin',
            icon: SlidersHorizontal,
            title: '插件管理',
            summary: '全局配色跟随、REST API、MCP 服务与配置备份更新',
        });
    }
    return list;
}

function readInitialSelection(items, current, completed, defaultPresetKeys) {
    const base = {};
    const partial = {};
    for (const item of items) {
        const state = item.read(current || {});
        base[item.key] = state.on;
        partial[item.key] = state.partial;
    }
    if (!completed && defaultPresetKeys.length > 0) {
        const values = { ...base };
        const touched = new Set();
        for (const key of defaultPresetKeys) {
            if (Object.hasOwn(values, key)) {
                values[key] = true;
                if (!base[key] || partial[key]) touched.add(key);
            }
        }
        return { base, partial, values, touched };
    }
    return { base, partial, values: { ...base }, touched: new Set() };
}

export function SettingsWelcome({
    open,
    version,
    onboarding,
    menu,
    saving,
    onComplete,
    onDismiss,
}) {
    const completed = Boolean(onboarding?.completed);
    const hasWooCommerce = Boolean(onboarding?.hasWooCommerce);
    const hasElementor = Boolean(onboarding?.hasElementor);
    const hasSeopress = Boolean(onboarding?.hasSeopress);
    const hasAgentProviders = Boolean(onboarding?.hasAgentProviders);

    const groups = useMemo(
        () => buildCatalog({ hasWooCommerce, hasElementor, hasSeopress }),
        [hasWooCommerce, hasElementor, hasSeopress]
    );
    const allItems = useMemo(() => groups.flatMap(group => group.items), [groups]);
    const presets = useMemo(() => buildPresets(hasWooCommerce), [hasWooCommerce]);
    const capabilities = useMemo(() => buildCapabilities(hasWooCommerce, menu), [hasWooCommerce, menu]);

    const [mounted, setMounted] = useState(open);
    const [visible, setVisible] = useState(open);
    const [step, setStep] = useState('welcome');
    const [stepDirection, setStepDirection] = useState('forward');
    const [selection, setSelection] = useState(() => readInitialSelection(
        allItems,
        onboarding?.current,
        completed,
        presets[0]?.keys || []
    ));
    const [error, setError] = useState('');
    const rootRef = useRef(null);
    const wasOpenRef = useRef(false);

    useEffect(() => {
        if (open) {
            const freshOpen = !wasOpenRef.current;
            wasOpenRef.current = true;
            if (freshOpen) {
                setStep('welcome');
                setStepDirection('forward');
                setError('');
                setSelection(readInitialSelection(
                    allItems,
                    onboarding?.current,
                    completed,
                    presets[0]?.keys || []
                ));
            }
            setMounted(true);
            const reduced = typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
            if (reduced) {
                setVisible(true);
                return undefined;
            }
            const frame = requestAnimationFrame(() => setVisible(true));
            return () => cancelAnimationFrame(frame);
        }
        wasOpenRef.current = false;
        setVisible(false);
        const reduced = typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
        if (reduced) {
            setMounted(false);
            return undefined;
        }
        const timer = setTimeout(() => setMounted(false), 220);
        return () => clearTimeout(timer);
    }, [open, allItems, onboarding?.current, completed, presets]);

    useEffect(() => {
        if (!mounted || typeof document === 'undefined') return undefined;
        document.body.classList.add('oyiso-welcome-open');
        return () => document.body.classList.remove('oyiso-welcome-open');
    }, [mounted]);

    useEffect(() => {
        if (!open || typeof document === 'undefined') return undefined;
        const previousFocused = document.activeElement;
        const focusFrame = requestAnimationFrame(() => {
            const container = rootRef.current;
            if (!container) return;
            const firstFocusable = container.querySelector('button:not([disabled]), a[href], input:not([disabled]), [tabindex]:not([tabindex="-1"])');
            if (firstFocusable && typeof firstFocusable.focus === 'function') {
                firstFocusable.focus({ preventScroll: true });
            } else if (typeof container.focus === 'function') {
                container.focus({ preventScroll: true });
            }
        });
        const onKeyDown = event => {
            if (event.key === 'Escape' && !saving) {
                event.preventDefault();
                handleSkip();
                return;
            }
            if (event.key === 'Tab' && rootRef.current) {
                const focusables = Array.from(
                    rootRef.current.querySelectorAll('a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])')
                ).filter(el => !el.hidden && el.offsetParent !== null);
                if (!focusables.length) return;
                const first = focusables[0];
                const last = focusables[focusables.length - 1];
                if (event.shiftKey) {
                    if (document.activeElement === first || !rootRef.current.contains(document.activeElement)) {
                        event.preventDefault();
                        last.focus({ preventScroll: true });
                    }
                } else if (document.activeElement === last || !rootRef.current.contains(document.activeElement)) {
                    event.preventDefault();
                    first.focus({ preventScroll: true });
                }
            }
        };
        window.addEventListener('keydown', onKeyDown);
        return () => {
            cancelAnimationFrame(focusFrame);
            window.removeEventListener('keydown', onKeyDown);
            if (previousFocused && previousFocused.isConnected && typeof previousFocused.focus === 'function') {
                previousFocused.focus({ preventScroll: true });
            }
        };
    }, [open, saving, completed]);

    function goToStep(nextStep) {
        if (nextStep === step) return;
        setStepDirection(nextStep === 'setup' ? 'forward' : 'backward');
        setStep(nextStep);
    }

    function toggleItem(key, nextValue) {
        setError('');
        setSelection(prev => {
            const nextValues = { ...prev.values, [key]: nextValue };
            const nextTouched = new Set(prev.touched);
            if (nextValue !== prev.base[key] || prev.partial[key]) {
                nextTouched.add(key);
            } else {
                nextTouched.delete(key);
            }
            return { ...prev, values: nextValues, touched: nextTouched };
        });
    }

    function applyPreset(preset) {
        setError('');
        const targetSet = new Set(preset.keys);
        setSelection(prev => {
            const nextValues = {};
            const nextTouched = new Set();
            for (const item of allItems) {
                const desired = targetSet.has(item.key);
                nextValues[item.key] = desired;
                if (desired !== prev.base[item.key] || prev.partial[item.key]) {
                    nextTouched.add(item.key);
                }
            }
            return { ...prev, values: nextValues, touched: nextTouched };
        });
    }

    function resetToCurrent() {
        setError('');
        setSelection(prev => ({
            ...prev,
            values: { ...prev.base },
            touched: new Set(),
        }));
    }

    const activePresetId = useMemo(() => {
        for (const preset of presets) {
            const set = new Set(preset.keys);
            const matches = allItems.every(item => Boolean(selection.values[item.key]) === set.has(item.key));
            if (matches) return preset.id;
        }
        return '';
    }, [presets, allItems, selection.values]);

    const enabledCount = useMemo(
        () => allItems.filter(item => Boolean(selection.values[item.key])).length,
        [allItems, selection.values]
    );

    const touchedCount = selection.touched.size;

    async function handleSkip() {
        if (saving) return;
        setError('');
        if (completed) {
            onDismiss?.();
            return;
        }
        const ok = await onComplete?.({ settings: {}, skipped: true, newlyEnabledAgent: false });
        if (!ok) {
            setError('保存引导状态失败，请重试。');
        }
    }

    async function handleSave() {
        if (saving) return;
        setError('');
        if (completed && touchedCount === 0) {
            onDismiss?.();
            return;
        }
        const payload = {};
        for (const item of allItems) {
            if (!selection.touched.has(item.key)) continue;
            item.write(payload, Boolean(selection.values[item.key]));
        }
        const newlyEnabledAgent = Boolean(selection.values.ai_agent)
            && !selection.base.ai_agent
            && !hasAgentProviders;
        const ok = await onComplete?.({
            settings: payload,
            skipped: Object.keys(payload).length === 0,
            newlyEnabledAgent,
        });
        if (!ok) {
            setError('配置保存失败，请稍后重试。');
        }
    }

    if (!mounted || typeof document === 'undefined') return null;

    const primarySaveLabel = saving
        ? '正在保存...'
        : touchedCount > 0
            ? '保存并进入设置'
            : completed
                ? '返回设置页'
                : '保持默认并进入';

    const content = (
        <div
            ref={rootRef}
            className="oyiso-welcome-root"
            role="dialog"
            aria-modal="true"
            aria-labelledby="oyiso-welcome-heading"
            data-state={visible ? 'open' : 'closed'}
        >
            <div className="oyiso-welcome-shell">
                <header className="oyiso-welcome-topbar">
                    <div className="oyiso-welcome-brand">
                        <span className="oyiso-welcome-brand-mark" aria-hidden="true">
                            <OyisoBrandIcon size={21} />
                        </span>
                        <span className="oyiso-welcome-brand-name">橘子猫头</span>
                        {version ? <span className="oyiso-welcome-brand-version">v{version}</span> : null}
                    </div>

                    <nav className="oyiso-welcome-steps" aria-label="引导步骤">
                        <button
                            type="button"
                            className="oyiso-welcome-step-btn"
                            aria-current={step === 'welcome' ? 'step' : undefined}
                            onClick={() => goToStep('welcome')}
                        >
                            <span className="oyiso-welcome-step-index" aria-hidden="true">
                                {step === 'setup' ? <Check size={12} strokeWidth={2.4} /> : '1'}
                            </span>
                            <span>欢迎</span>
                        </button>
                        <span className="oyiso-welcome-step-sep" aria-hidden="true" />
                        <button
                            type="button"
                            className="oyiso-welcome-step-btn"
                            aria-current={step === 'setup' ? 'step' : undefined}
                            onClick={() => goToStep('setup')}
                        >
                            <span className="oyiso-welcome-step-index" aria-hidden="true">2</span>
                            <span>快速配置</span>
                        </button>
                    </nav>

                    <button
                        type="button"
                        className="oyiso-welcome-skip-top"
                        disabled={saving}
                        onClick={handleSkip}
                    >
                        <SkipForward size={14} strokeWidth={1.9} aria-hidden="true" />
                        <span>跳过设置</span>
                    </button>
                </header>

                <OverlayScrollBox
                    className="oyiso-welcome-scroll"
                    viewportClassName="oyiso-welcome-viewport"
                    contentClassName="oyiso-welcome-stage-wrap"
                    fade
                >
                    <div
                        key={step}
                        className="oyiso-welcome-stage"
                        data-step={step}
                        data-direction={stepDirection}
                    >
                        {step === 'welcome' ? (
                            <div className="oyiso-welcome-intro">
                                <div className="oyiso-welcome-hero">
                                    <h1 id="oyiso-welcome-heading" className="oyiso-welcome-title">
                                        欢迎使用橘子猫头
                                    </h1>
                                    <p className="oyiso-welcome-lead">
                                        集中管理店铺运营、站点防护与 AI 助手。按需开启所需模块，所有配置随时可调整。
                                    </p>

                                    <div className="oyiso-welcome-env">
                                        <span className="oyiso-welcome-env-chip">
                                            <span className="oyiso-welcome-env-dot" aria-hidden="true" />
                                            WordPress 已就绪
                                        </span>
                                        {hasWooCommerce ? (
                                            <span className="oyiso-welcome-env-chip">
                                                <span className="oyiso-welcome-env-dot" aria-hidden="true" />
                                                已检测到 WooCommerce
                                            </span>
                                        ) : null}
                                    </div>

                                    <div className="oyiso-welcome-hero-actions">
                                        <button
                                            type="button"
                                            className="oyiso-welcome-btn oyiso-welcome-btn-primary"
                                            onClick={() => goToStep('setup')}
                                        >
                                            <span>开始快速配置</span>
                                            <ArrowRight size={15} strokeWidth={2} aria-hidden="true" />
                                        </button>
                                        <button
                                            type="button"
                                            className="oyiso-welcome-btn oyiso-welcome-btn-secondary"
                                            disabled={saving}
                                            onClick={handleSkip}
                                        >
                                            <SkipForward size={14} strokeWidth={1.9} aria-hidden="true" />
                                            <span>跳过设置</span>
                                        </button>
                                    </div>

                                    {error ? (
                                        <p className="oyiso-welcome-error" role="alert">{error}</p>
                                    ) : null}

                                    <p className="oyiso-welcome-footnote">
                                        之后可随时在「概览」重新打开此引导。
                                    </p>
                                </div>

                                <aside className="oyiso-welcome-preview" aria-label="核心模块一览">
                                    <div className="oyiso-welcome-preview-head">
                                        <span>核心模块</span>
                                        <span className="oyiso-welcome-preview-count">{capabilities.length} 大分类</span>
                                    </div>
                                    <ul className="oyiso-welcome-preview-list">
                                        {capabilities.map(cap => {
                                            const Icon = cap.icon;
                                            return (
                                                <li key={cap.id} className="oyiso-welcome-preview-row">
                                                    <span className="oyiso-welcome-preview-icon" aria-hidden="true">
                                                        <Icon size={16} strokeWidth={1.85} />
                                                    </span>
                                                    <span className="oyiso-welcome-preview-text">
                                                        <strong>{cap.title}</strong>
                                                        <span>{cap.summary}</span>
                                                    </span>
                                                </li>
                                            );
                                        })}
                                    </ul>
                                </aside>
                            </div>
                        ) : (
                            <div className="oyiso-welcome-setup">
                                <div className="oyiso-welcome-setup-head">
                                    <div>
                                        <h1 id="oyiso-welcome-heading" className="oyiso-welcome-setup-title">
                                            选择要开启的功能
                                        </h1>
                                        <p className="oyiso-welcome-setup-desc">
                                            可先选用推荐预设，再按站点需要微调开关。
                                        </p>
                                    </div>
                                    <div className="oyiso-welcome-presets" role="group" aria-label="快速预设">
                                        {presets.map(preset => (
                                            <button
                                                key={preset.id}
                                                type="button"
                                                className="oyiso-welcome-preset"
                                                data-active={activePresetId === preset.id ? 'true' : undefined}
                                                aria-pressed={activePresetId === preset.id}
                                                onClick={() => applyPreset(preset)}
                                            >
                                                {preset.label}
                                            </button>
                                        ))}
                                        {touchedCount > 0 ? (
                                            <button
                                                type="button"
                                                className="oyiso-welcome-preset oyiso-welcome-preset-reset"
                                                onClick={resetToCurrent}
                                            >
                                                恢复当前
                                            </button>
                                        ) : null}
                                    </div>
                                </div>

                                <div className="oyiso-welcome-groups">
                                    {groups.map(group => (
                                        <section key={group.id} className="oyiso-welcome-group">
                                            <h2 className="oyiso-welcome-group-title">{group.title}</h2>
                                            <div className="oyiso-welcome-list">
                                                {group.items.map(item => {
                                                    const Icon = item.icon;
                                                    const isOn = Boolean(selection.values[item.key]);
                                                    const isPartial = !selection.touched.has(item.key) && Boolean(selection.partial[item.key]);
                                                    const needsApiKey = item.key === 'ai_agent' && isOn && !hasAgentProviders;
                                                    const labelId = `oyiso-welcome-label-${item.key}`;
                                                    return (
                                                        <div
                                                            key={item.key}
                                                            className="oyiso-welcome-item"
                                                            data-enabled={isOn ? 'true' : undefined}
                                                            onClick={event => {
                                                                if (event.target.closest('button, [role="switch"]')) return;
                                                                toggleItem(item.key, !isOn);
                                                            }}
                                                        >
                                                            <span className="oyiso-welcome-item-icon" aria-hidden="true">
                                                                <Icon size={16} strokeWidth={1.85} />
                                                            </span>
                                                            <div className="oyiso-welcome-item-main">
                                                                <div className="oyiso-welcome-item-head">
                                                                    <span id={labelId} className="oyiso-welcome-item-title">
                                                                        {item.title}
                                                                    </span>
                                                                    {isPartial ? (
                                                                        <span className="oyiso-welcome-item-tag">部分开启</span>
                                                                    ) : needsApiKey ? (
                                                                        <span className="oyiso-welcome-item-tag is-info">后续配置模型</span>
                                                                    ) : null}
                                                                </div>
                                                                <p className="oyiso-welcome-item-desc">{item.desc}</p>
                                                            </div>
                                                            <Switch.Root
                                                                className="oyiso-switch"
                                                                checked={isOn}
                                                                disabled={saving}
                                                                onCheckedChange={next => toggleItem(item.key, next)}
                                                                aria-labelledby={labelId}
                                                            >
                                                                <Switch.Thumb className="oyiso-switch-thumb" />
                                                            </Switch.Root>
                                                        </div>
                                                    );
                                                })}
                                            </div>
                                        </section>
                                    ))}
                                </div>
                            </div>
                        )}
                    </div>
                </OverlayScrollBox>

                {step === 'setup' ? (
                    <footer className="oyiso-welcome-footer">
                        <div className="oyiso-welcome-footer-inner">
                            <div className="oyiso-welcome-footer-left">
                                <button
                                    type="button"
                                    className="oyiso-welcome-btn oyiso-welcome-btn-ghost"
                                    disabled={saving}
                                    onClick={() => goToStep('welcome')}
                                >
                                    <ArrowLeft size={14} strokeWidth={2} aria-hidden="true" />
                                    <span>上一步</span>
                                </button>
                                <span className="oyiso-welcome-summary">
                                    已选 {enabledCount} 项{touchedCount > 0 ? ` · ${touchedCount} 项变更` : ''}
                                </span>
                            </div>
                            <div className="oyiso-welcome-footer-right">
                                {error ? <span className="oyiso-welcome-error-inline" role="alert">{error}</span> : null}
                                <button
                                    type="button"
                                    className="oyiso-welcome-btn oyiso-welcome-btn-secondary"
                                    disabled={saving}
                                    onClick={handleSkip}
                                >
                                    <SkipForward size={14} strokeWidth={1.9} aria-hidden="true" />
                                    <span>跳过设置</span>
                                </button>
                                <button
                                    type="button"
                                    className="oyiso-welcome-btn oyiso-welcome-btn-primary"
                                    disabled={saving}
                                    onClick={handleSave}
                                >
                                    {saving ? <Loader2 size={14} className="oyiso-settings-spinner" aria-hidden="true" /> : null}
                                    <span>{primarySaveLabel}</span>
                                </button>
                            </div>
                        </div>
                    </footer>
                ) : null}
            </div>
        </div>
    );

    return createPortal(content, document.body);
}
