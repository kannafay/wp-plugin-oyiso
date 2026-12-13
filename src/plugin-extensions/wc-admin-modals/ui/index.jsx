import { createRoot, flushSync, useRef, useSyncExternalStore } from '@wordpress/element';
import { ImageMatchModal } from './image-match-modal';
import { WcAlertDialog } from './modal-shell';
import { QuickAttributesModal } from './quick-attributes-modal';
import { SkuConfirmModal } from './sku-confirm-modal';
import { VariationSplitModal } from './variation-split-modal';

function syncUpdate(fn) {
    if (typeof flushSync === 'function') {
        try {
            flushSync(fn);
            return;
        } catch {
            // Fall through when called inside an active React render
        }
    }
    fn();
}

function createModalStore() {
    let seq = 0;
    let state = {
        quickAttributes: null,
        imageMatch: null,
        skuConfirm: null,
        variationSplit: null,
        confirmDialog: null,
    };
    const listeners = new Set();

    const notify = () => {
        syncUpdate(() => {
            listeners.forEach(listener => listener());
        });
    };

    const setSlot = (slot, payload) => {
        state = {
            ...state,
            [slot]: payload ? { ...payload, id: ++seq } : null,
        };
        notify();
    };

    return {
        getSnapshot: () => state,
        subscribe: listener => {
            listeners.add(listener);
            return () => listeners.delete(listener);
        },
        openQuickAttributes(payload) {
            setSlot('quickAttributes', payload);
        },
        closeQuickAttributes() {
            setSlot('quickAttributes', null);
        },
        openImageMatch(payload) {
            setSlot('imageMatch', payload);
        },
        closeImageMatch() {
            setSlot('imageMatch', null);
        },
        openSkuConfirm(payload) {
            setSlot('skuConfirm', payload);
        },
        closeSkuConfirm() {
            setSlot('skuConfirm', null);
        },
        openVariationSplit(payload) {
            setSlot('variationSplit', payload);
        },
        closeVariationSplit() {
            setSlot('variationSplit', null);
        },
        openConfirm(payload) {
            if (state.confirmDialog?.resolve) {
                state.confirmDialog.resolve(false);
            }
            setSlot('confirmDialog', payload);
        },
        resolveConfirm(accepted) {
            const current = state.confirmDialog;
            setSlot('confirmDialog', null);
            current?.resolve?.(Boolean(accepted));
        },
        closeAll() {
            const pendingConfirm = state.confirmDialog;
            state = {
                quickAttributes: null,
                imageMatch: null,
                skuConfirm: null,
                variationSplit: null,
                confirmDialog: null,
            };
            notify();
            pendingConfirm?.resolve?.(false);
        },
    };
}

const store = createModalStore();

function WcAdminModalsHost() {
    const state = useSyncExternalStore(store.subscribe, store.getSnapshot, store.getSnapshot);
    const lastConfirmRef = useRef(null);
    if (state.confirmDialog) lastConfirmRef.current = state.confirmDialog;
    const displayConfirm = state.confirmDialog || lastConfirmRef.current;

    return (
        <>
            <QuickAttributesModal
                session={state.quickAttributes}
                onClose={store.closeQuickAttributes}
            />
            <ImageMatchModal
                session={state.imageMatch}
                onClose={store.closeImageMatch}
            />
            <SkuConfirmModal
                session={state.skuConfirm}
                onClose={store.closeSkuConfirm}
            />
            <VariationSplitModal
                session={state.variationSplit}
                onClose={store.closeVariationSplit}
            />
            <WcAlertDialog
                open={Boolean(state.confirmDialog)}
                onOpenChange={nextOpen => {
                    if (!nextOpen) store.resolveConfirm(false);
                }}
                title={displayConfirm?.title || '确认操作'}
                description={displayConfirm?.description || ''}
                cancelLabel={displayConfirm?.cancelLabel || '取消'}
                confirmLabel={displayConfirm?.confirmLabel || '确定'}
                danger={Boolean(displayConfirm?.danger)}
                onConfirm={() => store.resolveConfirm(true)}
            />
        </>
    );
}

let mountedRoot = null;

function ensureMounted() {
    if (mountedRoot || typeof document === 'undefined' || !document.body) {
        return;
    }
    let container = document.getElementById('oyiso-wc-modals-root');
    if (!container) {
        container = document.createElement('div');
        container.id = 'oyiso-wc-modals-root';
        document.body.appendChild(container);
    }
    mountedRoot = createRoot(container);
    syncUpdate(() => {
        mountedRoot.render(<WcAdminModalsHost />);
    });
}

window.oyisoWcModals = {
    openQuickAttributes(payload) {
        ensureMounted();
        store.openQuickAttributes(payload);
    },
    openImageMatch(payload) {
        ensureMounted();
        store.openImageMatch(payload);
    },
    openSkuConfirm(payload) {
        ensureMounted();
        store.openSkuConfirm(payload);
    },
    openVariationSplit(payload) {
        ensureMounted();
        store.openVariationSplit(payload);
    },
    confirm(options = {}) {
        ensureMounted();
        return new Promise(resolve => {
            store.openConfirm({ ...options, resolve });
        });
    },
    closeAll() {
        store.closeAll();
    },
};
