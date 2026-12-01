import { ContextMenu } from '@base-ui/react/context-menu';
import { Menu } from '@base-ui/react/menu';

function focusFirstItem(popup) {
    if (!popup) return;
    queueMicrotask(() => {
        if (!popup.hasAttribute('data-open')) return;
        popup.querySelector('[role^="menuitem"]:not([data-disabled])')?.focus({ preventScroll: true });
    });
}

// shadcn/ui's Base UI menu composition, using the assistant's scoped stylesheet.
export function DropdownMenuContent({ children, ...props }) {
    return (
        <Menu.Portal>
            <Menu.Positioner className="oyiso-agent-menu-positioner" positionMethod="fixed" align="end" sideOffset={8} collisionPadding={8}>
                <Menu.Popup ref={focusFirstItem} data-slot="dropdown-menu-content" className="oyiso-agent-settings-menu" {...props}>{children}</Menu.Popup>
            </Menu.Positioner>
        </Menu.Portal>
    );
}

export function ContextMenuContent({ children, ...props }) {
    return (
        <ContextMenu.Portal>
            <ContextMenu.Positioner className="oyiso-agent-menu-positioner" positionMethod="fixed" collisionPadding={8}>
                <ContextMenu.Popup ref={focusFirstItem} data-slot="context-menu-content" className="oyiso-agent-settings-menu" {...props}>{children}</ContextMenu.Popup>
            </ContextMenu.Positioner>
        </ContextMenu.Portal>
    );
}
