import { createRoot } from '@wordpress/element';
import { Toast } from '@base-ui/react/toast';
import { SettingsTooltipProvider } from '../../../admin/ui/form-controls';
import { ProductTableApp } from './product-table-app';

function mountProductTable() {
    const rootEl = document.getElementById('oyiso-product-table-root');
    const dataEl = document.getElementById('oyiso-product-table-data');
    if (!rootEl || !dataEl) return;

    let initialData = null;
    try {
        initialData = JSON.parse(dataEl.textContent || '{}');
    } catch {
        return;
    }

    const root = createRoot(rootEl);
    root.render(
        <Toast.Provider limit={3}>
            <SettingsTooltipProvider>
                <ProductTableApp initialData={initialData} />
            </SettingsTooltipProvider>
        </Toast.Provider>
    );
}

if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', mountProductTable, { once: true });
} else {
    mountProductTable();
}
