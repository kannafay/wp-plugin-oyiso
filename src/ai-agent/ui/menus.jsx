import { ContextMenu } from '@base-ui/react/context-menu';
import { Menu } from '@base-ui/react/menu';

const NAV_KEYS = new Set(['ArrowDown', 'ArrowUp', 'ArrowLeft', 'ArrowRight', 'Home', 'End', 'Tab']);

function isKeyboardFocus(element) {
    try {
        return !!element?.matches?.(':focus-visible');
    } catch {
        return false;
    }
}

function focusFirstItem(popup) {
    if (!popup) return;
    const fromKeyboard = isKeyboardFocus(document.activeElement);
    queueMicrotask(() => {
        if (!popup.hasAttribute('data-open')) return;
        popup.toggleAttribute('data-keyboard-nav', fromKeyboard);
        popup.querySelector('[role^="menuitem"]:not([data-disabled])')?.focus({ preventScroll: true });
    });
}

function withNavTracking(props) {
    const { onKeyDown, onPointerMove, onPointerDown, ...rest } = props;
    return {
        ...rest,
        onKeyDown(event) {
            if (NAV_KEYS.has(event.key)) event.currentTarget.setAttribute('data-keyboard-nav', '');
            onKeyDown?.(event);
        },
        onPointerMove(event) {
            if (event.currentTarget.hasAttribute('data-keyboard-nav')) {
                event.currentTarget.removeAttribute('data-keyboard-nav');
            }
            onPointerMove?.(event);
        },
        onPointerDown(event) {
            if (event.currentTarget.hasAttribute('data-keyboard-nav')) {
                event.currentTarget.removeAttribute('data-keyboard-nav');
            }
            onPointerDown?.(event);
        },
    };
}

// shadcn/ui's Base UI menu composition, using the assistant's scoped stylesheet.
export function DropdownMenuContent({ children, ...props }) {
    return (
        <Menu.Portal>
            <Menu.Positioner className="oyiso-agent-menu-positioner" positionMethod="fixed" align="end" sideOffset={8} collisionPadding={8}>
                <Menu.Popup ref={focusFirstItem} data-slot="dropdown-menu-content" className="oyiso-agent-settings-menu" {...withNavTracking(props)}>{children}</Menu.Popup>
            </Menu.Positioner>
        </Menu.Portal>
    );
}

export function ContextMenuContent({ children, ...props }) {
    return (
        <ContextMenu.Portal>
            <ContextMenu.Positioner className="oyiso-agent-menu-positioner" positionMethod="fixed" collisionPadding={8}>
                <ContextMenu.Popup ref={focusFirstItem} data-slot="context-menu-content" className="oyiso-agent-settings-menu" {...withNavTracking(props)}>{children}</ContextMenu.Popup>
            </ContextMenu.Positioner>
        </ContextMenu.Portal>
    );
}
