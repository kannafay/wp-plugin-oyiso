import { createRoot } from '@wordpress/element';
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
    root.render(<ProductTableApp initialData={initialData} />);
}

if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', mountProductTable, { once: true });
} else {
    mountProductTable();
}
