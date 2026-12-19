import { useEffect, useLayoutEffect, useMemo, useRef, useState } from '@wordpress/element';
import { Accordion } from '@base-ui/react/accordion';
import { Dialog } from '@base-ui/react/dialog';
import { ChevronDown, FileText, LayoutGrid, Menu, Package, Search, Sparkles, Store, Wrench, X } from 'lucide-react';
import { OyisoBrandIcon } from './brand-icon';
import { SettingsTooltip } from './form-controls';
import { OverlayScrollBox } from './scrollbar';
import { getSearchShortcutLabel } from './settings-search';

const SUB_ITEM_STRIDE = 35; // 33px item + 2px gap

export const categoryIcons = {
    shop: Store,
    content: FileText,
    'ai-agent': Sparkles,
    site: Wrench,
    plugin: Package,
};

function SettingsSearchTrigger({ onOpen }) {
    const shortcut = useMemo(() => getSearchShortcutLabel(), []);

    return (
        <button
            type="button"
            className="oyiso-settings-search oyiso-settings-search-trigger"
            aria-label="搜索设置项"
            aria-keyshortcuts="Control+K Meta+K"
            onClick={onOpen}
        >
            <Search size={14} strokeWidth={2} aria-hidden="true" />
            <span className="oyiso-settings-search-placeholder">搜索设置项</span>
            <kbd className="oyiso-settings-search-kbd" aria-hidden="true">{shortcut}</kbd>
        </button>
    );
}

function SubMenu({ pages, active, follow }) {
    const activeIndex = pages.findIndex(page => page.id === active);

    return (
        <div className="oyiso-settings-submenu-wrap">
            <ul className="oyiso-settings-sidebar-pages">
                {activeIndex >= 0 ? (
                    <li
                        className="oyiso-settings-slider"
                        aria-hidden="true"
                        style={{ transform: `translate3d(0, ${activeIndex * SUB_ITEM_STRIDE}px, 0)` }}
                    />
                ) : null}
                {pages.map(page => (
                    <li key={page.id}>
                        <a
                            href={'#tab=' + page.id}
                            data-tab-id={page.id}
                            aria-current={page.id === active ? 'page' : undefined}
                            onClick={event => follow(event, page.id)}
                        >
                            {page.title}
                        </a>
                    </li>
                ))}
            </ul>
        </div>
    );
}

export function SidebarMenu({ menu, active, select, version, overview, onOpenSearch, updateBadge }) {
    const groupId = menu.find(group => group.pages.some(page => page.id === active))?.id;
    const [expanded, setExpanded] = useState(() => (groupId ? [groupId] : []));
    const [scrolled, setScrolled] = useState(false);
    const viewportRef = useRef(null);

    useLayoutEffect(() => {
        if (!groupId) return;
        setExpanded(prev => (prev.includes(groupId) ? prev : [...prev, groupId]));
    }, [groupId]);

    useEffect(() => {
        const viewport = viewportRef.current;
        if (!viewport) return;
        const syncScrolled = () => setScrolled(viewport.scrollTop > 0);
        syncScrolled();
        viewport.addEventListener('scroll', syncScrolled, { passive: true });
        return () => viewport.removeEventListener('scroll', syncScrolled);
    }, []);

    function follow(event, id) {
        if (event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return;
        event.preventDefault();
        select(id);
    }

    const brandContent = (
        <>
            <span className="oyiso-settings-brand-icon" aria-hidden="true">
                <OyisoBrandIcon size={23} />
            </span>
            <span className="oyiso-settings-brand-meta">
                <span className="oyiso-settings-brand-name">橘子猫头</span>
                {version ? <small className="oyiso-settings-brand-version">v{version}</small> : null}
            </span>
        </>
    );

    const updateVersionMatch = updateBadge?.show && updateBadge?.text
        ? String(updateBadge.text).match(/v[\d.]+(?:-[\w.]+)?/i)
        : null;
    const updateLabel = updateVersionMatch ? `新版 ${updateVersionMatch[0]}` : (updateBadge?.text || '');

    return (
        <div className="oyiso-settings-sidebar">
            <div className="oyiso-settings-sidebar-header" data-scrolled={scrolled ? 'true' : undefined}>
                <div className="oyiso-settings-brand-row">
                    {overview ? (
                        <a className="oyiso-settings-brand" href="#tab=overview" onClick={event => follow(event, 'overview')}>
                            {brandContent}
                        </a>
                    ) : (
                        <div className="oyiso-settings-brand">{brandContent}</div>
                    )}
                    {updateBadge?.show && updateLabel ? (
                        <SettingsTooltip content={updateBadge.text} side="bottom">
                            <a
                                className="oyiso-settings-brand-update"
                                href={window.oyisoPluginUpdate?.updatePageUrl || '#tab=oyiso-update'}
                                aria-label={updateBadge.text}
                                onClick={event => follow(event, 'oyiso-update')}
                            >
                                <span className="oyiso-badge-dot" aria-hidden="true" />
                                <span>{updateLabel}</span>
                            </a>
                        </SettingsTooltip>
                    ) : null}
                </div>

                <SettingsSearchTrigger onOpen={onOpenSearch} />
            </div>

            <OverlayScrollBox
                className="oyiso-settings-sidebar-scroll"
                viewportClassName="oyiso-settings-sidebar-viewport"
                contentClassName="oyiso-settings-sidebar-content"
                viewportRef={viewportRef}
                fade
            >
                {overview ? (
                    <a
                        className="oyiso-settings-overview-link"
                        href="#tab=overview"
                        data-tab-id="overview"
                        aria-current={active === 'overview' ? 'page' : undefined}
                        onClick={event => follow(event, 'overview')}
                    >
                        <LayoutGrid size={16} strokeWidth={1.8} aria-hidden="true" />
                        <span>概览</span>
                    </a>
                ) : null}

                <Accordion.Root
                    className="oyiso-settings-accordion"
                    multiple={true}
                    value={expanded}
                    onValueChange={setExpanded}
                >
                    {menu.map(group => {
                        const Icon = categoryIcons[group.id] || Package;
                        const pages = group.pages.length ? group.pages : [{ id: group.id, title: group.title }];
                        return (
                            <Accordion.Item
                                key={group.id}
                                value={group.id}
                                className="oyiso-settings-nav-group"
                                data-settings-category={group.id}
                                data-current={group.id === groupId || undefined}
                            >
                                <Accordion.Header className="oyiso-settings-category-heading">
                                    <Accordion.Trigger className="oyiso-settings-category">
                                        <Icon size={16} strokeWidth={1.8} aria-hidden="true" />
                                        <span className="oyiso-settings-category-label">{group.title}</span>
                                        <ChevronDown size={14} strokeWidth={1.9} className="oyiso-settings-category-chevron" aria-hidden="true" />
                                    </Accordion.Trigger>
                                </Accordion.Header>
                                <Accordion.Panel className="oyiso-settings-accordion-panel" keepMounted>
                                    <div className="oyiso-settings-accordion-clip">
                                        <div className="oyiso-settings-accordion-inner">
                                            <SubMenu pages={pages} active={active} follow={follow} />
                                        </div>
                                    </div>
                                </Accordion.Panel>
                            </Accordion.Item>
                        );
                    })}
                </Accordion.Root>
            </OverlayScrollBox>
        </div>
    );
}

function getAdminBarBottom() {
    if (typeof document === 'undefined') return 0;
    const bar = document.getElementById('wpadminbar');
    if (!bar) return 0;
    const rect = bar.getBoundingClientRect();
    return rect.height > 0 ? Math.max(0, Math.round(rect.bottom)) : 0;
}

export function MobileSettingsMenu(props) {
    const [open, setOpen] = useState(false);
    const [drawerTop, setDrawerTop] = useState(getAdminBarBottom);
    const drawer = useRef(null);

    useLayoutEffect(() => {
        if (!open) return undefined;
        const syncTop = () => setDrawerTop(getAdminBarBottom());
        syncTop();
        window.addEventListener('scroll', syncTop, { passive: true });
        window.addEventListener('resize', syncTop, { passive: true });
        return () => {
            window.removeEventListener('scroll', syncTop);
            window.removeEventListener('resize', syncTop);
        };
    }, [open]);

    const handleOpenChange = nextOpen => {
        if (nextOpen) setDrawerTop(getAdminBarBottom());
        setOpen(nextOpen);
    };

    const drawerStyle = { '--oyiso-drawer-top': `${drawerTop}px` };

    return (
        <Dialog.Root open={open} onOpenChange={handleOpenChange}>
            <Dialog.Trigger className="oyiso-settings-mobile-trigger" aria-label="打开菜单">
                <Menu size={18} strokeWidth={1.8} aria-hidden="true" />
            </Dialog.Trigger>
            <Dialog.Portal>
                <Dialog.Backdrop className="oyiso-settings-drawer-backdrop" style={drawerStyle} />
                <Dialog.Popup ref={drawer} className="oyiso-settings-drawer" style={drawerStyle}>
                    <Dialog.Title className="screen-reader-text">插件设置导航</Dialog.Title>
                    <Dialog.Close className="oyiso-settings-drawer-close" aria-label="关闭菜单">
                        <X size={16} strokeWidth={1.8} aria-hidden="true" />
                    </Dialog.Close>
                    <SidebarMenu
                        {...props}
                        onOpenSearch={() => {
                            setOpen(false);
                            props.onOpenSearch?.();
                        }}
                        select={id => {
                            if (props.select(id)) setOpen(false);
                        }}
                    />
                </Dialog.Popup>
            </Dialog.Portal>
        </Dialog.Root>
    );
}
