(() => {
    'use strict';

    const docs = document.querySelector('[data-oyiso-rest-api-docs]');
    if (docs && typeof window.markdownit === 'function') {
        const renderer = window.markdownit({ html: false });
        docs.innerHTML = renderer.render(docs.textContent);
    }
})();
