(function () {
    'use strict';

    var config = window.oyisoEditorSwitcher;
    if (!config || !config.switchUrls) {
        return;
    }

    var MODE_LABELS = {
        oyiso: '橘子猫头编辑器',
        block: '区块编辑器',
        classic: '经典编辑器',
    };

    var MODE_SHORT = {
        oyiso: '橘子猫头',
        block: '区块',
        classic: '经典',
    };

    var ICON_SWITCH = '<svg class="oyiso-es-icon" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m16 3 4 4-4 4"/><path d="M20 7H4"/><path d="m8 21-4-4 4-4"/><path d="M4 17h16"/></svg>';
    var ICON_CHEVRON = '<svg class="oyiso-es-chevron" width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m6 9 6 6 6-6"/></svg>';
    var ICON_EXTERNAL = '<svg width="12.5" height="12.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M15 3h6v6"/><path d="M10 14 21 3"/><path d="M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6"/></svg>';

    function resolveLivePostId() {
        var postId = Number(config.postId || 0);
        if (postId > 0) {
            return postId;
        }
        try {
            var editorStore = window.wp && window.wp.data && window.wp.data.select && window.wp.data.select('core/editor');
            if (editorStore) {
                var liveId = Number(editorStore.getCurrentPostId ? editorStore.getCurrentPostId() : 0);
                var status = editorStore.getCurrentPostAttribute ? editorStore.getCurrentPostAttribute('status') : '';
                if (liveId > 0 && status && status !== 'auto-draft') {
                    return liveId;
                }
            }
        } catch (e) {}

        var idInput = document.getElementById('post_ID');
        var statusInput = document.getElementById('original_post_status');
        if (idInput && statusInput) {
            var domId = Number(idInput.value || 0);
            if (domId > 0 && statusInput.value && statusInput.value !== 'auto-draft') {
                return domId;
            }
        }
        return 0;
    }

    function buildTargetUrl(mode) {
        var liveId = resolveLivePostId();
        var url;
        if (liveId > 0 && config.adminPostUrl) {
            url = new URL(config.adminPostUrl, window.location.origin);
            url.searchParams.set('post', String(liveId));
            url.searchParams.set('action', 'edit');
        } else if (config.adminNewUrl) {
            url = new URL(config.adminNewUrl, window.location.origin);
            if (config.postType && config.postType !== 'post') {
                url.searchParams.set('post_type', config.postType);
            }
        } else if (config.switchUrls && config.switchUrls[mode]) {
            url = new URL(config.switchUrls[mode], window.location.origin);
        } else {
            return '#';
        }

        if (mode === config.defaultMode) {
            url.searchParams.delete('oyiso_editor');
        } else {
            url.searchParams.set('oyiso_editor', mode);
        }
        return url.toString();
    }

    function getOtherModes() {
        var order = ['oyiso', 'block', 'classic'];
        return order.filter(function (m) {
            return m !== config.effectiveMode;
        });
    }

    function getMenuItems(includeDefault) {
        var others = getOtherModes();
        var items = [];
        others.forEach(function (mode) {
            var isDefault = mode === config.defaultMode;
            if (!includeDefault && isDefault) {
                return;
            }
            items.push({
                mode: mode,
                label: (isDefault ? '切回' : '临时切至') + (MODE_LABELS[mode] || mode),
                badge: isDefault ? '默认' : '',
            });
        });
        return items;
    }

    var activePopover = null;
    var activeTrigger = null;

    function closePopover() {
        if (!activePopover) {
            return;
        }
        var pop = activePopover;
        var trig = activeTrigger;
        activePopover = null;
        activeTrigger = null;
        if (trig) {
            trig.setAttribute('aria-expanded', 'false');
        }
        pop.classList.remove('is-open');
        window.setTimeout(function () {
            if (pop.parentNode) {
                pop.parentNode.removeChild(pop);
            }
        }, 160);
    }

    function positionPopover(pop, anchorEl, alignEnd) {
        var rect = anchorEl.getBoundingClientRect();
        var popRect = pop.getBoundingClientRect();
        var margin = 12;
        var left = alignEnd ? rect.right - popRect.width : rect.left;
        left = Math.max(margin, Math.min(window.innerWidth - popRect.width - margin, left));
        var top = rect.bottom + 6;
        if (top + popRect.height > window.innerHeight - margin) {
            top = Math.max(margin, rect.top - popRect.height - 6);
        }
        pop.style.left = Math.round(left) + 'px';
        pop.style.top = Math.round(top) + 'px';
        pop.style.transformOrigin = alignEnd ? 'top right' : 'top left';
    }

    function openPopover(triggerEl, anchorEl, includeDefault, alignEnd) {
        if (activeTrigger === triggerEl) {
            closePopover();
            return;
        }
        closePopover();

        var pop = document.createElement('div');
        pop.className = 'oyiso-es-popover';
        pop.setAttribute('role', 'menu');
        pop.setAttribute('aria-label', '切换编辑器');

        var items = getMenuItems(includeDefault);
        items.forEach(function (item) {
            var link = document.createElement('a');
            link.className = 'oyiso-es-popover-item';
            link.setAttribute('role', 'menuitem');
            link.href = buildTargetUrl(item.mode);
            link.dataset.oyisoSwitchMode = item.mode;

            var textSpan = document.createElement('span');
            textSpan.textContent = item.label;
            link.appendChild(textSpan);

            if (item.badge) {
                var badge = document.createElement('span');
                badge.className = 'oyiso-es-popover-badge';
                badge.textContent = item.badge;
                link.appendChild(badge);
            }

            link.addEventListener('click', function () {
                link.href = buildTargetUrl(item.mode);
            });
            pop.appendChild(link);
        });

        if (config.settingsUrl) {
            var sep = document.createElement('div');
            sep.className = 'oyiso-es-popover-sep';
            pop.appendChild(sep);

            var settingsLink = document.createElement('a');
            settingsLink.className = 'oyiso-es-popover-item';
            settingsLink.setAttribute('role', 'menuitem');
            settingsLink.href = config.settingsUrl;
            settingsLink.innerHTML = '<span>默认编辑器设置</span>' + ICON_EXTERNAL;
            pop.appendChild(settingsLink);
        }

        document.body.appendChild(pop);
        positionPopover(pop, anchorEl || triggerEl, alignEnd);

        activePopover = pop;
        activeTrigger = triggerEl;
        triggerEl.setAttribute('aria-expanded', 'true');

        window.requestAnimationFrame(function () {
            if (activePopover === pop) {
                pop.classList.add('is-open');
                var firstItem = pop.querySelector('[role="menuitem"]');
                if (firstItem && typeof firstItem.focus === 'function') {
                    firstItem.focus({ preventScroll: true });
                }
            }
        });
    }

    document.addEventListener('mousedown', function (event) {
        if (!activePopover) {
            return;
        }
        if (activePopover.contains(event.target) || (activeTrigger && activeTrigger.contains(event.target))) {
            return;
        }
        closePopover();
    }, true);

    document.addEventListener('keydown', function (event) {
        if (!activePopover) {
            return;
        }
        if (event.key === 'Escape') {
            event.preventDefault();
            var triggerToFocus = activeTrigger;
            closePopover();
            if (triggerToFocus && triggerToFocus.isConnected && typeof triggerToFocus.focus === 'function') {
                triggerToFocus.focus({ preventScroll: true });
            }
            return;
        }
        if (event.key === 'ArrowDown' || event.key === 'ArrowUp' || event.key === 'Home' || event.key === 'End') {
            var menuItems = Array.prototype.slice.call(activePopover.querySelectorAll('[role="menuitem"]'));
            if (!menuItems.length) return;
            event.preventDefault();
            var idx = menuItems.indexOf(document.activeElement);
            var nextIdx = event.key === 'Home'
                ? 0
                : event.key === 'End'
                    ? menuItems.length - 1
                    : idx === -1
                        ? (event.key === 'ArrowDown' ? 0 : menuItems.length - 1)
                        : (idx + (event.key === 'ArrowDown' ? 1 : -1) + menuItems.length) % menuItems.length;
            menuItems[nextIdx].focus({ preventScroll: true });
            return;
        }
        if (event.key === 'Tab') {
            closePopover();
        }
    });

    window.addEventListener('resize', closePopover);
    window.addEventListener('scroll', closePopover, true);

    function createSwitcherElement(surface) {
        var wrap = document.createElement('div');
        wrap.className = 'oyiso-es-wrap oyiso-es-wrap--' + surface;
        wrap.id = 'oyiso-editor-switcher-bar';
        wrap.setAttribute('data-oyiso-editor-switcher', surface);

        var alignEnd = surface === 'block';

        if (config.isOverride && config.defaultMode && config.defaultMode !== config.effectiveMode) {
            var split = document.createElement('div');
            split.className = 'oyiso-es-split';

            var returnLink = document.createElement('a');
            returnLink.className = 'oyiso-es-btn oyiso-es-btn--return';
            returnLink.href = buildTargetUrl(config.defaultMode);
            returnLink.setAttribute('data-oyiso-switch-mode', config.defaultMode);
            returnLink.setAttribute('aria-label', '切回' + (MODE_LABELS[config.defaultMode] || config.defaultMode));
            returnLink.innerHTML = ICON_SWITCH + '<span class="oyiso-es-label">切回' + (MODE_SHORT[config.defaultMode] || '') + '</span>';
            returnLink.addEventListener('click', function () {
                returnLink.href = buildTargetUrl(config.defaultMode);
            });

            var caret = document.createElement('button');
            caret.type = 'button';
            caret.className = 'oyiso-es-caret';
            caret.setAttribute('aria-label', '更多编辑器选项');
            caret.setAttribute('aria-haspopup', 'menu');
            caret.setAttribute('aria-expanded', 'false');
            caret.innerHTML = ICON_CHEVRON;
            caret.addEventListener('click', function (event) {
                event.preventDefault();
                event.stopPropagation();
                openPopover(caret, split, false, alignEnd);
            });

            split.appendChild(returnLink);
            split.appendChild(caret);
            wrap.appendChild(split);
            return wrap;
        }

        var trigger = document.createElement('button');
        trigger.type = 'button';
        trigger.className = 'oyiso-es-btn oyiso-es-btn--trigger';
        trigger.setAttribute('aria-label', '切换编辑器');
        trigger.setAttribute('aria-haspopup', 'menu');
        trigger.setAttribute('aria-expanded', 'false');
        trigger.innerHTML = ICON_SWITCH + '<span class="oyiso-es-label">切换编辑器</span>' + ICON_CHEVRON;
        trigger.addEventListener('click', function (event) {
            event.preventDefault();
            event.stopPropagation();
            openPopover(trigger, trigger, true, alignEnd);
        });
        wrap.appendChild(trigger);
        return wrap;
    }

    function bindClassicSwitcher() {
        var existing = document.querySelector('[data-oyiso-editor-switcher="classic"]');
        if (!existing) {
            return;
        }
        var returnLink = existing.querySelector('[data-oyiso-switch-mode]');
        if (returnLink) {
            returnLink.addEventListener('click', function () {
                returnLink.href = buildTargetUrl(returnLink.getAttribute('data-oyiso-switch-mode'));
            });
        }
        var trigger = existing.querySelector('[data-oyiso-es-menu-trigger]');
        if (trigger) {
            var includeDefault = trigger.getAttribute('data-include-default') === '1';
            var anchor = existing.querySelector('.oyiso-es-split') || trigger;
            trigger.addEventListener('click', function (event) {
                event.preventDefault();
                event.stopPropagation();
                openPopover(trigger, anchor, includeDefault, false);
            });
        }
    }

    function mountBlockHeaderSwitcher() {
        var settingsHost = document.querySelector('.editor-header__settings, .edit-post-header__settings');
        if (!settingsHost) {
            return false;
        }
        if (settingsHost.querySelector('#oyiso-editor-switcher-bar')) {
            return true;
        }
        var bar = createSwitcherElement('block');
        settingsHost.insertBefore(bar, settingsHost.firstChild);
        return true;
    }

    function registerGutenbergPlugin() {
        var wp = window.wp;
        if (!wp || !wp.plugins || !wp.element || typeof wp.plugins.registerPlugin !== 'function') {
            return;
        }
        var editorApi = wp.editor || wp.editPost;
        if (!editorApi) {
            return;
        }
        var el = wp.element.createElement;
        var Fragment = wp.element.Fragment;
        var PluginMoreMenuItem = editorApi.PluginMoreMenuItem;
        var PluginDocumentSettingPanel = editorApi.PluginDocumentSettingPanel;
        if (!PluginMoreMenuItem && !PluginDocumentSettingPanel) {
            return;
        }

        function OyisoEditorSwitcherPlugin() {
            var items = getMenuItems(true);
            var children = [];

            if (PluginMoreMenuItem) {
                items.forEach(function (item) {
                    children.push(
                        el(
                            PluginMoreMenuItem,
                            {
                                key: 'more-' + item.mode,
                                onClick: function () {
                                    window.location.href = buildTargetUrl(item.mode);
                                },
                            },
                            item.label
                        )
                    );
                });
            }

            if (PluginDocumentSettingPanel) {
                var panelLinks = items.map(function (item) {
                    var isReturn = item.mode === config.defaultMode;
                    return el(
                        'a',
                        {
                            key: 'panel-' + item.mode,
                            className: 'oyiso-es-panel-link' + (isReturn ? ' is-primary' : ''),
                            href: buildTargetUrl(item.mode),
                            onClick: function (event) {
                                event.currentTarget.href = buildTargetUrl(item.mode);
                            },
                        },
                        el('span', null, item.label),
                        isReturn ? el('span', { className: 'oyiso-es-popover-badge' }, '默认') : null
                    );
                });

                if (config.settingsUrl) {
                    panelLinks.push(
                        el(
                            'a',
                            {
                                key: 'panel-settings',
                                className: 'oyiso-es-panel-settings',
                                href: config.settingsUrl,
                            },
                            '默认编辑器设置 ↗'
                        )
                    );
                }

                children.push(
                    el(
                        PluginDocumentSettingPanel,
                        {
                            key: 'doc-panel',
                            name: 'oyiso-editor-switcher-panel',
                            title: '切换编辑器',
                        },
                        el('div', { className: 'oyiso-es-panel-actions' }, panelLinks)
                    )
                );
            }

            return el(Fragment, null, children);
        }

        try {
            wp.plugins.registerPlugin('oyiso-editor-switcher', {
                render: OyisoEditorSwitcherPlugin,
            });
        } catch (e) {}
    }

    function boot() {
        if (config.effectiveMode === 'classic') {
            bindClassicSwitcher();
            return;
        }

        if (config.effectiveMode === 'block') {
            registerGutenbergPlugin();
            mountBlockHeaderSwitcher();

            var observedRoot = document.getElementById('editor')
                || document.querySelector('.interface-interface-skeleton')
                || document.body;
            var observer = new MutationObserver(function () {
                if (observedRoot === document.body) {
                    var scoped = document.getElementById('editor') || document.querySelector('.interface-interface-skeleton');
                    if (scoped) {
                        observer.disconnect();
                        observedRoot = scoped;
                        observer.observe(observedRoot, { childList: true, subtree: true });
                    }
                }
                if (!document.getElementById('oyiso-editor-switcher-bar')) {
                    mountBlockHeaderSwitcher();
                }
            });
            observer.observe(observedRoot, { childList: true, subtree: true });
        }
    }

    if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', boot, { once: true });
    } else {
        boot();
    }
})();
