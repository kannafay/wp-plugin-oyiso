import { Fragment, useLayoutEffect, useMemo, useRef, useState } from '@wordpress/element';
import { Accordion } from '@base-ui/react/accordion';
import { Autocomplete } from '@base-ui/react/autocomplete';
import { Dialog } from '@base-ui/react/dialog';
import { Cat, ChevronDown, FileText, LayoutGrid, Menu, Package, Search, Sparkles, Store, Wrench, X } from 'lucide-react';
import { OverlayScrollBox } from './scrollbar';

const SUB_ITEM_STRIDE = 35; // 33px item + 2px gap
const SUB_DIVIDER_STRIDE = 13; // 1px line + 10px vertical margin + 2px gap

export const categoryIcons = {
    shop: Store,
    content: FileText,
    'ai-agent': Sparkles,
    site: Wrench,
    plugin: Package,
};

function SettingsSearch({ items, select, container, inputRef }) {
    const [query, setQuery] = useState('');
    const term = query.trim().toLowerCase();
    const filteredItems = useMemo(() => {
        const rank = page => {
            const title = page.title.toLowerCase();
            if (title === term) return 0;
            return title.includes(term) ? 1 : 2;
        };
        return term ? items.filter(page => page.search.includes(term)).sort((a, b) => rank(a) - rank(b)) : [];
    }, [items, term]);

    return (
        <Autocomplete.Root
            items={items}
            filteredItems={filteredItems}
            itemToStringValue={page => page.title}
            value={query}
            onValueChange={(value, details) => setQuery(details.reason === 'item-press' ? '' : value)}
            autoHighlight
            openOnInputClick={false}
        >
            <Autocomplete.InputGroup className="oyiso-settings-search">
                <Search size={14} strokeWidth={2} aria-hidden="true" />
                <Autocomplete.Input
                    ref={inputRef}
                    aria-label="搜索设置项"
                    placeholder="搜索设置项"
                    autoComplete="off"
                />
                {query ? (
                    <Autocomplete.Clear className="oyiso-settings-search-clear" aria-label="清除搜索">
                        <X size={13} strokeWidth={2} aria-hidden="true" />
                    </Autocomplete.Clear>
                ) : (
                    <span className="oyiso-settings-search-kbd" aria-hidden="true">⌘K</span>
                )}
            </Autocomplete.InputGroup>
            <Autocomplete.Portal container={container}>
                <Autocomplete.Positioner className="oyiso-settings-popup-positioner" align="start" sideOffset={6} collisionPadding={10}>
                    <Autocomplete.Popup className="oyiso-settings-popup oyiso-settings-search-results">
                        {term ? <Autocomplete.Empty className="oyiso-settings-empty">未找到匹配的设置项</Autocomplete.Empty> : null}
                        <Autocomplete.List>
                            {page => (
                                <Autocomplete.Item
                                    key={page.id}
                                    value={page}
                                    className="oyiso-settings-popup-item"
                                    onClick={() => {
                                        select(page.id);
                                        setQuery('');
                                    }}
                                >
                                    <span>{page.title}</span>
                                    {page.category ? <small>{page.category}</small> : null}
                                </Autocomplete.Item>
                            )}
                        </Autocomplete.List>
                    </Autocomplete.Popup>
                </Autocomplete.Positioner>
            </Autocomplete.Portal>
        </Autocomplete.Root>
    );
}

function SubMenu({ pages, active, follow }) {
    const activeIndex = pages.findIndex(page => page.id === active);
    const hasConfig = pages.some(page => page.editable !== false);
    const dividerIndex = hasConfig ? pages.findIndex(page => page.editable === false) : -1;
    const sliderY = activeIndex * SUB_ITEM_STRIDE + (dividerIndex > 0 && activeIndex >= dividerIndex ? SUB_DIVIDER_STRIDE : 0);

    return (
        <div className="oyiso-settings-submenu-wrap">
            <ul className="oyiso-settings-sidebar-pages">
                {activeIndex >= 0 ? (
                    <li
                        className="oyiso-settings-slider"
                        aria-hidden="true"
                        style={{ transform: `translate3d(0, ${sliderY}px, 0)` }}
                    />
                ) : null}
                {pages.map((page, index) => (
                    <Fragment key={page.id}>
                        {index === dividerIndex && dividerIndex > 0 ? (
                            <li className="oyiso-settings-sidebar-divider" aria-hidden="true" />
                        ) : null}
                        <li>
                            <a
                                href={'#tab=' + page.id}
                                data-tab-id={page.id}
                                aria-current={page.id === active ? 'page' : undefined}
                                onClick={event => follow(event, page.id)}
                            >
                                {page.title}
                            </a>
                        </li>
                    </Fragment>
                ))}
            </ul>
        </div>
    );
}

export function SidebarMenu({ menu, active, items, select, version, overview, container, searchInputRef, updateBadge }) {
    const groupId = menu.find(group => group.pages.some(page => page.id === active))?.id;
    const [expanded, setExpanded] = useState(() => (groupId ? [groupId] : []));

    useLayoutEffect(() => {
        setExpanded(prev => {
            if (!groupId) return prev.length ? [] : prev;
            return prev.length === 1 && prev[0] === groupId ? prev : [groupId];
        });
    }, [groupId]);

    function follow(event, id) {
        if (event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return;
        event.preventDefault();
        select(id);
    }

    const brandContent = (
        <>
            <span className="oyiso-settings-brand-icon" aria-hidden="true">
                <Cat size={20} strokeWidth={2} />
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
        <OverlayScrollBox className="oyiso-settings-sidebar" viewportClassName="oyiso-settings-sidebar-viewport" contentClassName="oyiso-settings-sidebar-content">
            <div className="oyiso-settings-brand-row">
                {overview ? (
                    <a className="oyiso-settings-brand" href="#tab=overview" onClick={event => follow(event, 'overview')}>
                        {brandContent}
                    </a>
                ) : (
                    <div className="oyiso-settings-brand">{brandContent}</div>
                )}
                {updateBadge?.show && updateLabel ? (
                    <a
                        className="oyiso-settings-brand-update"
                        href={window.oyisoPluginUpdate?.updatePageUrl || '#tab=oyiso-update'}
                        title={updateBadge.text}
                        aria-label={updateBadge.text}
                        onClick={event => follow(event, 'oyiso-update')}
                    >
                        <span className="oyiso-badge-dot" aria-hidden="true" />
                        <span>{updateLabel}</span>
                    </a>
                ) : null}
            </div>

            <SettingsSearch items={items} select={select} container={container} inputRef={searchInputRef} />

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
                multiple={false}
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
    );
}

export function MobileSettingsMenu(props) {
    const [open, setOpen] = useState(false);
    const drawer = useRef(null);

    return (
        <Dialog.Root open={open} onOpenChange={setOpen}>
            <Dialog.Trigger className="oyiso-settings-mobile-trigger" aria-label="打开菜单">
                <Menu size={18} strokeWidth={1.8} aria-hidden="true" />
            </Dialog.Trigger>
            <Dialog.Portal>
                <Dialog.Backdrop className="oyiso-settings-drawer-backdrop" />
                <Dialog.Popup ref={drawer} className="oyiso-settings-drawer">
                    <Dialog.Title className="screen-reader-text">插件设置导航</Dialog.Title>
                    <Dialog.Close className="oyiso-settings-drawer-close" aria-label="关闭菜单">
                        <X size={16} strokeWidth={1.8} aria-hidden="true" />
                    </Dialog.Close>
                    <SidebarMenu
                        {...props}
                        searchInputRef={undefined}
                        container={drawer}
                        select={id => {
                            if (props.select(id)) setOpen(false);
                        }}
                    />
                </Dialog.Popup>
            </Dialog.Portal>
        </Dialog.Root>
    );
}
