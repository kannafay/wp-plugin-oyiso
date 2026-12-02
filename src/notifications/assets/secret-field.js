(function () {
    'use strict';

    var EYE_SVG = '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M2.062 12.348a1 1 0 0 1 0-.696 10.75 10.75 0 0 1 19.876 0 1 1 0 0 1 0 .696 10.75 10.75 0 0 1-19.876 0"/><circle cx="12" cy="12" r="3"/></svg>';
    var EYE_OFF_SVG = '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M10.733 5.076a10.744 10.744 0 0 1 11.205 6.575 1 1 0 0 1 0 .696 10.747 10.747 0 0 1-1.444 2.49"/><path d="M14.084 14.158a3 3 0 0 1-4.242-4.242"/><path d="M17.479 17.499a10.75 10.75 0 0 1-15.417-5.151 1 1 0 0 1 0-.696 10.75 10.75 0 0 1 4.446-5.143"/><path d="m2 2 20 20"/></svg>';

    function setSecretFieldVisibility(input, button, isVisible) {
        var label = isVisible ? '隐藏密钥' : '显示密钥';

        input.type = isVisible ? 'text' : 'password';
        button.setAttribute('aria-label', label);
        button.setAttribute('aria-pressed', isVisible ? 'true' : 'false');
        button.title = label;
        button.innerHTML = isVisible ? EYE_OFF_SVG : EYE_SVG;
    }

    function initializeSecretField(field) {
        var input = field.querySelector('input');

        if (!input) {
            return;
        }

        var wrapper = input.closest('.oyiso-secret-input');
        var button;

        if (wrapper) {
            button = wrapper.querySelector('.oyiso-secret-toggle');
        } else {
            wrapper = document.createElement('div');
            button = document.createElement('button');

            wrapper.className = 'oyiso-secret-input';
            button.type = 'button';
            button.className = 'oyiso-secret-toggle';

            input.parentNode.insertBefore(wrapper, input);
            wrapper.appendChild(input);
            wrapper.appendChild(button);
        }

        if (button) {
            setSecretFieldVisibility(input, button, false);
        }
    }

    function initializeSecretFields(root) {
        if (root.matches && root.matches('.oyiso-secret-field')) {
            initializeSecretField(root);
        }

        if (root.querySelectorAll) {
            root.querySelectorAll('.oyiso-secret-field').forEach(initializeSecretField);
        }
    }

    document.addEventListener('DOMContentLoaded', function () {
        initializeSecretFields(document);

        var observer = new MutationObserver(function (mutations) {
            mutations.forEach(function (mutation) {
                mutation.addedNodes.forEach(function (node) {
                    if (node.nodeType === 1) {
                        initializeSecretFields(node);
                    }
                });
            });
        });

        observer.observe(document.body, {
            childList: true,
            subtree: true
        });
    });

    document.addEventListener('click', function (event) {
        var target = event.target;
        var button = target && target.closest
            ? target.closest('.oyiso-secret-toggle')
            : null;

        if (!button) {
            return;
        }

        var wrapper = button.closest('.oyiso-secret-input');
        var input = wrapper ? wrapper.querySelector('input') : null;

        if (!input) {
            return;
        }

        event.preventDefault();
        setSecretFieldVisibility(input, button, input.type !== 'text');
    });
}());
