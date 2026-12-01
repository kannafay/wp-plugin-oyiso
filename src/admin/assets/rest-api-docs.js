(() => {
    'use strict';

    const docs = document.querySelector('[data-oyiso-rest-api-docs]');
    if (!docs) return;

    const content = docs.querySelector('[data-rest-api-content]');
    const markdown = content.textContent.trim();
    if (typeof window.markdownit === 'function') renderReference();

    function splitAtHeading(elements, tagName) {
        const sections = [[]];
        for (const element of elements) {
            if (element.tagName === tagName) sections.push([]);
            sections.at(-1).push(element);
        }
        return sections;
    }

    function renderReference() {
        const template = document.createElement('template');
        template.innerHTML = window.markdownit({ html: false }).render(markdown);

        const [overviewNodes, ...sections] = splitAtHeading(template.content.children, 'H3');
        const overview = document.createElement('div');
        overview.className = 'oyiso-rest-api-overview';
        overview.append(...overviewNodes);
        for (const method of overview.querySelectorAll('li > code:first-child')) {
            method.dataset.method = method.textContent;
        }

        const layout = document.createElement('div');
        layout.className = 'oyiso-rest-api-layout';
        const examples = document.createElement('div');
        examples.className = 'oyiso-rest-api-examples';

        for (const [title, ...body] of sections) {
            const section = document.createElement('section');
            section.append(title);
            const [introduction, ...groups] = splitAtHeading(body, 'H4');
            section.append(...introduction);
            if (groups.length === 0) {
                examples.append(section);
                continue;
            }

            section.className = 'oyiso-rest-api-fields';
            for (const [index, [heading, ...reference]] of groups.entries()) {
                const group = document.createElement('details');
                const summary = document.createElement('summary');
                summary.textContent = heading.textContent;
                group.open = index === 0;
                group.append(summary, ...reference);
                section.append(group);
            }
            layout.append(section);
        }

        if (examples.childElementCount) layout.append(examples);
        content.replaceChildren(overview, layout);
    }

    async function copyText(text) {
        if (navigator.clipboard?.writeText) {
            try {
                await navigator.clipboard.writeText(text);
                return true;
            } catch {
                // Use the selection fallback on HTTP sites and when clipboard permission is denied.
            }
        }

        const previousFocus = document.activeElement;
        const buffer = document.createElement('textarea');
        buffer.className = 'oyiso-rest-api-copy-buffer';
        buffer.value = text;
        buffer.readOnly = true;
        buffer.tabIndex = -1;
        document.body.append(buffer);
        buffer.focus({ preventScroll: true });
        buffer.select();
        try {
            return document.execCommand('copy');
        } catch {
            return false;
        } finally {
            buffer.remove();
            previousFocus?.focus({ preventScroll: true });
        }
    }

    const button = docs.querySelector('[data-copy-prompt]');
    const label = docs.querySelector('[data-copy-label]');
    const status = docs.querySelector('[data-copy-status]');
    const manualCopy = docs.querySelector('[data-copy-manual]');
    const originalLabel = label.textContent;
    const prompt = [
        '请根据下面的接口说明，帮我查询或修改橘子猫头插件设置。',
        `本站接口 ${docs.dataset.endpoint}`,
        '先用 GET 查看当前设置。修改时只提交我明确指定的字段和值。若没有已授权的连接，请给出请求示例。文档中的示例用于说明格式。',
        '',
        '## 设置 REST API',
        markdown,
        '',
        '## 我的需求',
        '',
    ].join('\n');
    let resetLabel;

    async function copyPrompt(fromOverview = false) {
        const copied = await copyText(prompt);
        if (fromOverview) {
            if (copied) document.dispatchEvent(new CustomEvent('oyiso-settings-notice', { detail: '已复制接口文档，可以粘贴给 AI。' }));
            else document.dispatchEvent(new CustomEvent('oyiso-settings-navigate', { detail: 'rest-api', cancelable: true }));
        }
        window.clearTimeout(resetLabel);
        manualCopy.hidden = copied;
        label.textContent = copied ? '已复制' : originalLabel;
        status.textContent = copied ? '已复制，可以粘贴给 AI。' : '请手动复制选中的说明。';
        if (copied) {
            resetLabel = window.setTimeout(() => { label.textContent = originalLabel; }, 2000);
        } else {
            const field = manualCopy.querySelector('textarea');
            field.value = prompt;
            requestAnimationFrame(() => {
                field.focus();
                field.select();
            });
        }
    }
    button.addEventListener('click', () => copyPrompt());
    document.addEventListener('oyiso-rest-api-copy', () => copyPrompt(true));
    button.hidden = false;
})();
