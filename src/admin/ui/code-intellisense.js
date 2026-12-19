const VOID_HTML_TAGS = new Set([
    'area', 'base', 'br', 'col', 'embed', 'hr', 'img', 'input', 'link', 'meta', 'param', 'source', 'track', 'wbr',
]);

const HTML_SNIPPETS = [
    {
        label: 'script',
        kind: 'snippet',
        detail: '<script>...</script>',
        insert: '<script>\n  $0\n</script>',
    },
    {
        label: 'script:src',
        kind: 'snippet',
        detail: '外部脚本 (defer)',
        insert: '<script defer src="$0"></script>',
    },
    {
        label: 'script:async',
        kind: 'snippet',
        detail: '异步外部脚本',
        insert: '<script async src="$0"></script>',
    },
    {
        label: 'script:module',
        kind: 'snippet',
        detail: 'ES Module 脚本',
        insert: '<script type="module">\n  $0\n</script>',
    },
    {
        label: 'script:ld',
        kind: 'snippet',
        detail: 'JSON-LD 结构化数据',
        insert: '<script type="application/ld+json">\n{\n  "@context": "https://schema.org",\n  $0\n}\n</script>',
    },
    {
        label: 'style',
        kind: 'snippet',
        detail: '<style>...</style>',
        insert: '<style>\n  $0\n</style>',
    },
    {
        label: 'meta',
        kind: 'snippet',
        detail: '<meta name content>',
        insert: '<meta name="$0" content="">',
    },
    {
        label: 'meta:verify',
        kind: 'snippet',
        detail: '站点验证 Meta',
        insert: '<meta name="google-site-verification" content="$0">',
    },
    {
        label: 'meta:og',
        kind: 'snippet',
        detail: 'Open Graph Meta',
        insert: '<meta property="og:$0" content="">',
    },
    {
        label: 'meta:vp',
        kind: 'snippet',
        detail: 'Viewport 适配',
        insert: '<meta name="viewport" content="width=device-width, initial-scale=1">$0',
    },
    {
        label: 'link:css',
        kind: 'snippet',
        detail: '外部样式表',
        insert: '<link rel="stylesheet" href="$0">',
    },
    {
        label: 'link:preconnect',
        kind: 'snippet',
        detail: '预连接域名',
        insert: '<link rel="preconnect" href="$0" crossorigin>',
    },
    {
        label: 'link:preload',
        kind: 'snippet',
        detail: '预加载资源',
        insert: '<link rel="preload" href="$0" as="">',
    },
    {
        label: 'link:icon',
        kind: 'snippet',
        detail: '网站图标',
        insert: '<link rel="icon" href="$0">',
    },
    {
        label: 'noscript',
        kind: 'snippet',
        detail: '<noscript>...</noscript>',
        insert: '<noscript>\n  $0\n</noscript>',
    },
    {
        label: '!--',
        kind: 'snippet',
        detail: 'HTML 注释',
        insert: '<!-- $0 -->',
    },
];

const HTML_TAGS = [
    ['a', '<a href="$0"></a>', '超链接'],
    ['article', '<article>$0</article>', '文章块'],
    ['aside', '<aside>$0</aside>', '侧栏'],
    ['audio', '<audio controls src="$0"></audio>', '音频'],
    ['b', '<b>$0</b>', '粗体'],
    ['blockquote', '<blockquote>$0</blockquote>', '引用'],
    ['br', '<br>$0', '换行'],
    ['button', '<button type="button">$0</button>', '按钮'],
    ['canvas', '<canvas id="$0"></canvas>', '画布'],
    ['code', '<code>$0</code>', '行内代码'],
    ['details', '<details>\n  <summary>$0</summary>\n</details>', '折叠详情'],
    ['dialog', '<dialog>$0</dialog>', '对话框'],
    ['div', '<div>$0</div>', '块级容器'],
    ['em', '<em>$0</em>', '强调'],
    ['figure', '<figure>$0</figure>', '图文容器'],
    ['footer', '<footer>$0</footer>', '页脚'],
    ['form', '<form action="$0" method="post">\n  \n</form>', '表单'],
    ['h1', '<h1>$0</h1>', '一级标题'],
    ['h2', '<h2>$0</h2>', '二级标题'],
    ['h3', '<h3>$0</h3>', '三级标题'],
    ['h4', '<h4>$0</h4>', '四级标题'],
    ['header', '<header>$0</header>', '页眉'],
    ['hr', '<hr>$0', '分隔线'],
    ['i', '<i>$0</i>', '斜体'],
    ['iframe', '<iframe src="$0" loading="lazy"></iframe>', '内嵌框架'],
    ['img', '<img src="$0" alt="" loading="lazy">', '图片'],
    ['input', '<input type="$0" name="">', '输入框'],
    ['label', '<label for="$0"></label>', '表单标签'],
    ['li', '<li>$0</li>', '列表项'],
    ['link', '<link rel="$0" href="">', '外部资源'],
    ['main', '<main>$0</main>', '主内容'],
    ['nav', '<nav>$0</nav>', '导航'],
    ['ol', '<ol>\n  <li>$0</li>\n</ol>', '有序列表'],
    ['p', '<p>$0</p>', '段落'],
    ['picture', '<picture>$0</picture>', '响应式图片'],
    ['pre', '<pre><code>$0</code></pre>', '预格式化代码'],
    ['section', '<section>$0</section>', '区块'],
    ['select', '<select name="$0"></select>', '下拉框'],
    ['small', '<small>$0</small>', '小号文本'],
    ['source', '<source src="$0" type="">', '媒体源'],
    ['span', '<span>$0</span>', '行内容器'],
    ['strong', '<strong>$0</strong>', '加粗强调'],
    ['summary', '<summary>$0</summary>', '折叠标题'],
    ['svg', '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24">$0</svg>', 'SVG 矢量'],
    ['table', '<table>\n  $0\n</table>', '表格'],
    ['template', '<template>\n  $0\n</template>', 'HTML 模板'],
    ['textarea', '<textarea name="$0"></textarea>', '多行输入'],
    ['time', '<time datetime="$0"></time>', '时间'],
    ['ul', '<ul>\n  <li>$0</li>\n</ul>', '无序列表'],
    ['video', '<video controls src="$0"></video>', '视频'],
];

const HTML_GLOBAL_ATTRS = [
    ['id', 'id="$0"', '唯一标识'],
    ['class', 'class="$0"', 'CSS 类名'],
    ['style', 'style="$0"', '行内样式'],
    ['title', 'title="$0"', '提示文本'],
    ['hidden', 'hidden$0', '隐藏元素'],
    ['data-', 'data-$0=""', '自定义数据'],
    ['aria-label', 'aria-label="$0"', '无障碍标签'],
    ['aria-hidden', 'aria-hidden="$0"', '无障碍隐藏'],
    ['role', 'role="$0"', 'ARIA 角色'],
    ['tabindex', 'tabindex="$0"', '焦点顺序'],
];

const HTML_TAG_ATTRS = {
    script: [
        ['src', 'src="$0"', '脚本地址'],
        ['defer', 'defer$0', '延迟执行'],
        ['async', 'async$0', '异步加载'],
        ['type', 'type="$0"', '脚本类型'],
        ['crossorigin', 'crossorigin="$0"', '跨域凭证'],
        ['integrity', 'integrity="$0"', 'SRI 校验'],
        ['referrerpolicy', 'referrerpolicy="$0"', '来源策略'],
        ['nomodule', 'nomodule$0', '旧浏览器回退'],
        ['nonce', 'nonce="$0"', 'CSP 随机数'],
    ],
    link: [
        ['rel', 'rel="$0"', '关系类型'],
        ['href', 'href="$0"', '资源地址'],
        ['as', 'as="$0"', '预加载类型'],
        ['type', 'type="$0"', 'MIME 类型'],
        ['media', 'media="$0"', '媒体查询'],
        ['crossorigin', 'crossorigin="$0"', '跨域凭证'],
        ['integrity', 'integrity="$0"', 'SRI 校验'],
        ['sizes', 'sizes="$0"', '图标尺寸'],
    ],
    meta: [
        ['name', 'name="$0"', '元信息名称'],
        ['content', 'content="$0"', '元信息内容'],
        ['property', 'property="$0"', 'OG 属性名'],
        ['charset', 'charset="$0"', '字符编码'],
        ['http-equiv', 'http-equiv="$0"', 'HTTP 等效头'],
    ],
    style: [
        ['media', 'media="$0"', '媒体查询'],
        ['nonce', 'nonce="$0"', 'CSP 随机数'],
    ],
    a: [
        ['href', 'href="$0"', '链接地址'],
        ['target', 'target="$0"', '打开方式'],
        ['rel', 'rel="$0"', '链接关系'],
        ['download', 'download="$0"', '下载文件名'],
    ],
    img: [
        ['src', 'src="$0"', '图片地址'],
        ['alt', 'alt="$0"', '替代文本'],
        ['width', 'width="$0"', '宽度'],
        ['height', 'height="$0"', '高度'],
        ['loading', 'loading="$0"', '加载策略'],
        ['decoding', 'decoding="$0"', '解码方式'],
        ['srcset', 'srcset="$0"', '响应式图集'],
    ],
    iframe: [
        ['src', 'src="$0"', '页面地址'],
        ['width', 'width="$0"', '宽度'],
        ['height', 'height="$0"', '高度'],
        ['loading', 'loading="$0"', '懒加载'],
        ['sandbox', 'sandbox="$0"', '沙箱权限'],
        ['allow', 'allow="$0"', '特性策略'],
        ['allowfullscreen', 'allowfullscreen$0', '允许全屏'],
    ],
    button: [
        ['type', 'type="$0"', '按钮类型'],
        ['disabled', 'disabled$0', '禁用'],
        ['name', 'name="$0"', '字段名'],
        ['value', 'value="$0"', '值'],
    ],
    input: [
        ['type', 'type="$0"', '输入类型'],
        ['name', 'name="$0"', '字段名'],
        ['value', 'value="$0"', '默认值'],
        ['placeholder', 'placeholder="$0"', '占位提示'],
        ['required', 'required$0', '必填'],
        ['disabled', 'disabled$0', '禁用'],
        ['autocomplete', 'autocomplete="$0"', '自动填充'],
    ],
};

const HTML_ATTR_VALUES = {
    type: ['text/javascript', 'module', 'application/ld+json', 'text/css', 'button', 'submit', 'text', 'email', 'hidden'],
    rel: ['stylesheet', 'preconnect', 'dns-prefetch', 'preload', 'icon', 'canonical', 'noopener noreferrer', 'nofollow'],
    target: ['_blank', '_self', '_parent', '_top'],
    loading: ['lazy', 'eager'],
    crossorigin: ['anonymous', 'use-credentials'],
    as: ['script', 'style', 'font', 'image', 'fetch'],
    decoding: ['async', 'sync', 'auto'],
    'aria-hidden': ['true', 'false'],
};

const CSS_SNIPPETS = [
    { label: '@media', kind: 'snippet', detail: '响应式媒体查询', insert: '@media (max-width: 768px) {\n  $0\n}' },
    { label: '@keyframes', kind: 'snippet', detail: '关键帧动画', insert: '@keyframes $0 {\n  from { opacity: 0; }\n  to { opacity: 1; }\n}' },
    { label: '@supports', kind: 'snippet', detail: '特性查询', insert: '@supports ($0) {\n  \n}' },
    { label: '@layer', kind: 'snippet', detail: '级联层', insert: '@layer $0 {\n  \n}' },
    { label: '@import', kind: 'snippet', detail: '引入样式表', insert: '@import url("$0");' },
    { label: ':root', kind: 'snippet', detail: 'CSS 变量根作用域', insert: ':root {\n  --$0: ;\n}' },
];

const CSS_MODERN_PROPS = [
    'align-items', 'align-self', 'animation', 'aspect-ratio', 'backdrop-filter', 'background', 'background-color',
    'background-image', 'block-size', 'border', 'border-color', 'border-radius', 'bottom', 'box-shadow', 'box-sizing',
    'color', 'color-scheme', 'column-gap', 'container-type', 'content', 'cursor', 'display', 'filter', 'flex',
    'flex-direction', 'flex-wrap', 'font-family', 'font-size', 'font-weight', 'gap', 'grid-template-columns',
    'grid-template-rows', 'height', 'inline-size', 'inset', 'justify-content', 'left', 'letter-spacing', 'line-height',
    'margin', 'margin-bottom', 'margin-top', 'max-height', 'max-width', 'min-height', 'min-width', 'object-fit',
    'opacity', 'outline', 'overflow', 'overflow-x', 'overflow-y', 'padding', 'place-items', 'pointer-events',
    'position', 'right', 'row-gap', 'scroll-behavior', 'text-align', 'text-decoration', 'text-overflow', 'top',
    'transform', 'transition', 'user-select', 'visibility', 'white-space', 'width', 'z-index',
];

const CSS_COMMON_VALUES = [
    'none', 'auto', 'inherit', 'initial', 'unset', 'block', 'inline', 'inline-block', 'flex', 'inline-flex', 'grid',
    'contents', 'relative', 'absolute', 'fixed', 'sticky', 'center', 'flex-start', 'flex-end', 'space-between',
    'space-around', 'stretch', 'hidden', 'visible', 'scroll', 'pointer', 'not-allowed', 'transparent', 'currentColor',
    'solid', 'dashed', 'cover', 'contain', 'nowrap', 'wrap', 'column', 'row', 'ease', 'ease-in-out', 'linear',
    'var(--$0)', 'calc($0)', 'clamp($0)', '!important',
];

const JS_SNIPPETS = [
    {
        label: 'domready',
        kind: 'snippet',
        detail: 'DOMContentLoaded 监听',
        insert: "document.addEventListener('DOMContentLoaded', () => {\n  $0\n});",
    },
    {
        label: 'onload',
        kind: 'snippet',
        detail: 'window load 监听',
        insert: "window.addEventListener('load', () => {\n  $0\n});",
    },
    {
        label: 'clg',
        kind: 'snippet',
        detail: 'console.log(...)',
        insert: 'console.log($0);',
    },
    {
        label: 'qs',
        kind: 'snippet',
        detail: 'document.querySelector(...)',
        insert: "document.querySelector('$0')",
    },
    {
        label: 'qsa',
        kind: 'snippet',
        detail: 'document.querySelectorAll(...)',
        insert: "document.querySelectorAll('$0')",
    },
    {
        label: 'ael',
        kind: 'snippet',
        detail: 'addEventListener(...)',
        insert: "addEventListener('$0', (event) => {\n  \n});",
    },
    {
        label: 'fetch',
        kind: 'snippet',
        detail: 'fetch 请求',
        insert: "fetch('$0')\n  .then((res) => res.json())\n  .then((data) => {\n    \n  });",
    },
    {
        label: 'setTimeout',
        kind: 'function',
        detail: '延迟定时器',
        insert: 'setTimeout(() => {\n  $0\n}, 300);',
    },
    {
        label: 'setInterval',
        kind: 'function',
        detail: '周期定时器',
        insert: 'setInterval(() => {\n  $0\n}, 1000);',
    },
    {
        label: 'iife',
        kind: 'snippet',
        detail: '立即执行函数',
        insert: '(() => {\n  $0\n})();',
    },
    {
        label: 'jqready',
        kind: 'snippet',
        detail: 'jQuery Ready (WordPress)',
        insert: 'jQuery(function ($) {\n  $0\n});',
    },
];

const JS_KEYWORDS = [
    'const', 'let', 'var', 'function', 'async', 'await', 'return', 'if', 'else', 'for', 'while', 'switch', 'case',
    'break', 'continue', 'try', 'catch', 'finally', 'throw', 'new', 'class', 'extends', 'import', 'export', 'default',
    'typeof', 'instanceof', 'in', 'of', 'true', 'false', 'null', 'undefined', 'this', 'void',
];

const JS_GLOBALS = [
    ['document', 'variable', 'DOM 文档'],
    ['window', 'variable', '浏览器窗口'],
    ['console', 'variable', '控制台'],
    ['localStorage', 'variable', '本地存储'],
    ['sessionStorage', 'variable', '会话存储'],
    ['location', 'variable', '地址栏对象'],
    ['navigator', 'variable', '浏览器信息'],
    ['history', 'variable', '浏览历史'],
    ['JSON', 'class', 'JSON 工具'],
    ['Math', 'class', '数学函数'],
    ['Date', 'class', '日期时间'],
    ['Promise', 'class', '异步 Promise'],
    ['URL', 'class', 'URL 解析'],
    ['URLSearchParams', 'class', '查询参数'],
    ['FormData', 'class', '表单数据'],
    ['CustomEvent', 'class', '自定义事件'],
    ['MutationObserver', 'class', 'DOM 变更监听'],
    ['IntersectionObserver', 'class', '元素可见监听'],
    ['ResizeObserver', 'class', '尺寸变化监听'],
    ['requestAnimationFrame', 'function', '动画帧回调'],
    ['encodeURIComponent', 'function', 'URL 编码'],
    ['decodeURIComponent', 'function', 'URL 解码'],
    ['jQuery', 'function', 'WordPress jQuery'],
];

const JS_MEMBER_HINTS = {
    document: [
        ['querySelector', 'function', "querySelector('$0')", '查找首个匹配元素'],
        ['querySelectorAll', 'function', "querySelectorAll('$0')", '查找全部匹配元素'],
        ['getElementById', 'function', "getElementById('$0')", '按 ID 查找'],
        ['createElement', 'function', "createElement('$0')", '创建元素'],
        ['addEventListener', 'function', "addEventListener('$0', (event) => {\n  \n})", '绑定事件'],
        ['head', 'property', 'head$0', '<head> 节点'],
        ['body', 'property', 'body$0', '<body> 节点'],
        ['documentElement', 'property', 'documentElement$0', '<html> 根节点'],
        ['cookie', 'property', 'cookie$0', 'Cookie 字符串'],
        ['readyState', 'property', 'readyState$0', '加载状态'],
        ['title', 'property', 'title$0', '页面标题'],
    ],
    window: [
        ['addEventListener', 'function', "addEventListener('$0', (event) => {\n  \n})", '绑定窗口事件'],
        ['dataLayer', 'property', 'dataLayer$0', 'GTM 数据层'],
        ['gtag', 'function', "gtag('$0')", 'Google Analytics'],
        ['location', 'property', 'location$0', '当前地址'],
        ['localStorage', 'property', 'localStorage$0', '本地存储'],
        ['scrollTo', 'function', 'scrollTo({ top: $0, behavior: "smooth" })', '平滑滚动'],
        ['matchMedia', 'function', "matchMedia('$0')", '媒体查询'],
        ['innerWidth', 'property', 'innerWidth$0', '视口宽度'],
        ['innerHeight', 'property', 'innerHeight$0', '视口高度'],
    ],
    console: [
        ['log', 'function', 'log($0)', '输出日志'],
        ['warn', 'function', 'warn($0)', '输出警告'],
        ['error', 'function', 'error($0)', '输出错误'],
        ['info', 'function', 'info($0)', '输出信息'],
        ['table', 'function', 'table($0)', '表格输出'],
        ['group', 'function', 'group($0)', '日志分组'],
        ['groupEnd', 'function', 'groupEnd()$0', '结束分组'],
    ],
    localStorage: [
        ['getItem', 'function', "getItem('$0')", '读取键值'],
        ['setItem', 'function', "setItem('$0', '')", '写入键值'],
        ['removeItem', 'function', "removeItem('$0')", '删除键值'],
        ['clear', 'function', 'clear()$0', '清空存储'],
    ],
    sessionStorage: [
        ['getItem', 'function', "getItem('$0')", '读取键值'],
        ['setItem', 'function', "setItem('$0', '')", '写入键值'],
        ['removeItem', 'function', "removeItem('$0')", '删除键值'],
        ['clear', 'function', 'clear()$0', '清空存储'],
    ],
    JSON: [
        ['parse', 'function', 'parse($0)', '解析 JSON'],
        ['stringify', 'function', 'stringify($0, null, 2)', '序列化 JSON'],
    ],
    location: [
        ['href', 'property', 'href$0', '完整 URL'],
        ['pathname', 'property', 'pathname$0', '路径部分'],
        ['search', 'property', 'search$0', '查询字符串'],
        ['hash', 'property', 'hash$0', '锚点部分'],
        ['origin', 'property', 'origin$0', '站点源'],
        ['reload', 'function', 'reload()$0', '刷新页面'],
    ],
    Math: [
        ['floor', 'function', 'floor($0)', '向下取整'],
        ['ceil', 'function', 'ceil($0)', '向上取整'],
        ['round', 'function', 'round($0)', '四舍五入'],
        ['max', 'function', 'max($0)', '最大值'],
        ['min', 'function', 'min($0)', '最小值'],
        ['random', 'function', 'random()$0', '随机数'],
    ],
};

const TEXT_PROSE_TAGS = new Set([
    'p', 'span', 'a', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'label', 'button', 'li', 'td', 'th',
    'title', 'textarea', 'strong', 'em', 'b', 'i', 'small', 'summary', 'blockquote', 'code', 'pre',
]);

const KIND_ICON_SVG = {
    tag: '<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><path d="M5.5 4.5 2 8l3.5 3.5M10.5 4.5 14 8l-3.5 3.5"/></svg>',
    snippet: '<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round"><path d="M2.5 3.5h11v7h-11z"/><path d="M5 13h6" stroke-dasharray="1.5 2"/></svg>',
    attr: '<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round"><path d="M9.8 3.2a3.3 3.3 0 0 0-4.3 4.3L2.5 10.5 5.5 13.5l3-3a3.3 3.3 0 0 0 4.3-4.3l-1.9 1.9-2-2 1.9-1.9z"/></svg>',
    value: '<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round"><rect x="2.5" y="3.5" width="11" height="9" rx="1.5"/><path d="M5.5 6.5h5M5.5 9.5h3.5"/></svg>',
    property: '<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round"><path d="M9.8 3.2a3.3 3.3 0 0 0-4.3 4.3L2.5 10.5 5.5 13.5l3-3a3.3 3.3 0 0 0 4.3-4.3l-1.9 1.9-2-2 1.9-1.9z"/></svg>',
    function: '<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round"><path d="M8 2.2 13 5v6l-5 2.8L3 11V5l5-2.8z"/><path d="M3 5l5 2.8L13 5M8 7.8v6"/></svg>',
    keyword: '<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round"><path d="M2.5 4h11M2.5 8h7M2.5 12h9"/></svg>',
    variable: '<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round"><rect x="2.5" y="4" width="11" height="8" rx="1.5"/><path d="M5.5 8h5"/></svg>',
    class: '<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round"><path d="M8 2.5 13.5 8 8 13.5 2.5 8 8 2.5z"/></svg>',
};

const KIND_CLASS = {
    tag: 'is-tag',
    snippet: 'is-snippet',
    attr: 'is-attr',
    value: 'is-value',
    property: 'is-prop',
    function: 'is-fn',
    keyword: 'is-kw',
    variable: 'is-var',
    class: 'is-cls',
};

function isWordBoundary(label, idx) {
    if (idx === 0) return true;
    const prev = label[idx - 1];
    const curr = label[idx];
    if (prev === '-' || prev === ':' || prev === '_' || prev === '.' || prev === '/') return true;
    return prev >= 'a' && prev <= 'z' && curr >= 'A' && curr <= 'Z';
}

/**
 * VS Code style matcher returning { score, indices } or null when unmatched.
 * In strictPrefix mode (bare HTML tags), only startsWith matches are accepted.
 */
function matchLabel(label, prefix, strictPrefix = false) {
    if (!prefix) return { score: 1, indices: [] };
    const hay = label.toLowerCase();
    const needle = prefix.toLowerCase();

    if (hay === needle) {
        return { score: 120, indices: Array.from({ length: needle.length }, (_, i) => i) };
    }
    if (hay.startsWith(needle)) {
        return {
            score: 95 - Math.min(20, hay.length - needle.length),
            indices: Array.from({ length: needle.length }, (_, i) => i),
        };
    }
    if (strictPrefix) return null;

    // Contiguous match starting at a word boundary (e.g. 'verify' in 'meta:verify', 'radius' in 'border-radius')
    let searchPos = hay.indexOf(needle);
    while (searchPos >= 0) {
        if (isWordBoundary(label, searchPos)) {
            return {
                score: 72 - Math.min(18, searchPos),
                indices: Array.from({ length: needle.length }, (_, i) => searchPos + i),
            };
        }
        searchPos = hay.indexOf(needle, searchPos + 1);
    }

    // VS Code fuzzy subsequence starting on a word boundary (e.g. 'qs' -> 'querySelector', 'bgc' -> 'background-color')
    let startPos = hay.indexOf(needle[0]);
    while (startPos >= 0 && !isWordBoundary(label, startPos)) {
        startPos = hay.indexOf(needle[0], startPos + 1);
    }
    if (startPos < 0) return null;

    const indices = [startPos];
    let boundaryHits = 1;
    let cursor = startPos + 1;
    for (let ni = 1; ni < needle.length; ni += 1) {
        const ch = needle[ni];
        let pick = -1;
        // Prefer next word-boundary occurrence first, then earliest occurrence
        for (let hi = cursor; hi < hay.length; hi += 1) {
            if (hay[hi] === ch) {
                if (isWordBoundary(label, hi)) {
                    pick = hi;
                    boundaryHits += 1;
                    break;
                }
                if (pick < 0) pick = hi;
            }
        }
        if (pick < 0) return null;
        indices.push(pick);
        cursor = pick + 1;
    }

    const span = indices[indices.length - 1] - indices[0];
    return { score: 52 + boundaryHits * 6 - Math.min(25, span), indices };
}

function applySnippet(cm, data, completion) {
    const template = completion.insert ?? completion.text ?? completion.label;
    const from = completion.from || data.from;
    const to = completion.to || data.to;
    const indent = (cm.getLine(from.line).match(/^[ \t]*/) || [''])[0];
    const indented = template.includes('\n')
        ? template.split('\n').map((line, idx) => (idx === 0 ? line : indent + line)).join('\n')
        : template;

    const markerIdx = indented.indexOf('$0');
    const cleanText = markerIdx >= 0 ? indented.slice(0, markerIdx) + indented.slice(markerIdx + 2) : indented;

    cm.replaceRange(cleanText, from, to, 'complete');

    if (markerIdx >= 0) {
        const beforeCursor = indented.slice(0, markerIdx);
        const lines = beforeCursor.split('\n');
        const targetLine = from.line + lines.length - 1;
        const targetCh = lines.length === 1
            ? from.ch + lines[0].length
            : lines[lines.length - 1].length;
        cm.setCursor({ line: targetLine, ch: targetCh });
    }
}

function renderHintItem(element, _data, completion) {
    const doc = element.ownerDocument;
    const kind = completion.kind || 'variable';

    const iconWrap = doc.createElement('span');
    iconWrap.className = `oyiso-cm-hint-icon ${KIND_CLASS[kind] || 'is-var'}`;
    iconWrap.setAttribute('data-kind', kind);
    iconWrap.setAttribute('aria-hidden', 'true');
    iconWrap.innerHTML = KIND_ICON_SVG[kind] || KIND_ICON_SVG.variable;

    const labelEl = doc.createElement('span');
    labelEl.className = 'oyiso-cm-hint-label';
    const label = completion.label || completion.text || '';
    const matchSet = new Set(completion.matchIndices || []);

    if (matchSet.size > 0) {
        let i = 0;
        while (i < label.length) {
            const matched = matchSet.has(i);
            let j = i + 1;
            while (j < label.length && matchSet.has(j) === matched) j += 1;
            const chunk = label.slice(i, j);
            if (matched) {
                const mark = doc.createElement('mark');
                mark.className = 'oyiso-cm-hint-match';
                mark.textContent = chunk;
                labelEl.appendChild(mark);
            } else {
                labelEl.appendChild(doc.createTextNode(chunk));
            }
            i = j;
        }
    } else {
        labelEl.textContent = label;
    }

    element.appendChild(iconWrap);
    element.appendChild(labelEl);

    if (completion.detail) {
        const detail = doc.createElement('span');
        detail.className = 'oyiso-cm-hint-detail';
        detail.textContent = completion.detail;
        element.appendChild(detail);
    }
}

function buildCompletion(entry, from, to, match) {
    return {
        text: entry.label,
        label: entry.label,
        kind: entry.kind || 'variable',
        detail: entry.detail || '',
        insert: entry.insert ?? entry.label,
        matchIndices: match.indices,
        from,
        to,
        hint: applySnippet,
        render: renderHintItem,
        _score: (entry.boost || 0) + match.score,
    };
}

function finalizeList(entries, from, to, prefix, { limit = 24, strictPrefix = false } = {}) {
    const seen = new Set();
    const list = [];
    for (const entry of entries) {
        const key = `${entry.kind || ''}:${entry.label}`;
        if (seen.has(key)) continue;
        const match = matchLabel(entry.label, prefix, strictPrefix);
        if (!match) continue;
        seen.add(key);
        list.push(buildCompletion(entry, from, to, match));
    }
    list.sort((a, b) => b._score - a._score || a.label.localeCompare(b.label));
    if (!list.length) return null;
    return { list: list.slice(0, limit), from, to };
}

function collectBufferWords(cm, exclude) {
    const text = cm.getValue();
    if (!text) return [];
    const matches = text.match(/[a-zA-Z_$][a-zA-Z0-9_$-]{2,}/g) || [];
    const seen = new Set();
    const words = [];
    for (const word of matches) {
        if (word === exclude || seen.has(word)) continue;
        seen.add(word);
        words.push(word);
        if (words.length >= 80) break;
    }
    return words;
}

function getInnerModeName(cm, token) {
    const CM = window.wp?.CodeMirror;
    if (CM?.innerMode) {
        try {
            return CM.innerMode(cm.getMode(), token.state)?.mode?.name || 'xml';
        } catch {
            // Fall through.
        }
    }
    return 'xml';
}

function getHtmlHints(cm, cur, lineBefore, token) {
    // 1. Inside attribute value quotes: e.g. <script type="mo|
    const attrValMatch = lineBefore.match(/([a-zA-Z0-9_-]+)\s*=\s*["']([^"']*)$/);
    if (attrValMatch) {
        const attrName = attrValMatch[1].toLowerCase();
        const prefix = attrValMatch[2];
        const values = HTML_ATTR_VALUES[attrName];
        if (!values) return null;
        const from = { line: cur.line, ch: cur.ch - prefix.length };
        return finalizeList(
            values.map(val => ({ label: val, kind: 'value', insert: `${val}$0`, detail: attrName })),
            from,
            cur,
            prefix,
        );
    }

    // 2. Closing tag: </sc|
    const closeMatch = lineBefore.match(/<\/([a-zA-Z0-9-]*)$/);
    if (closeMatch) {
        const prefix = closeMatch[1];
        const from = { line: cur.line, ch: cur.ch - prefix.length };
        const openTag = token?.state?.htmlState?.context?.tagName || token?.state?.curState?.htmlState?.context?.tagName;
        const entries = HTML_TAGS
            .filter(([tag]) => !VOID_HTML_TAGS.has(tag))
            .map(([tag, , detail]) => ({
                label: tag,
                kind: 'tag',
                detail: tag === openTag ? '闭合当前标签' : detail,
                insert: `${tag}>$0`,
                boost: tag === openTag ? 40 : 0,
            }));
        return finalizeList(entries, from, cur, prefix);
    }

    // 3. Opening tag name after '<': <sc| or <!|
    const openTagMatch = lineBefore.match(/<([a-zA-Z0-9:!-]*)$/);
    if (openTagMatch) {
        const prefix = openTagMatch[1];
        const from = { line: cur.line, ch: cur.ch - prefix.length - 1 };
        const entries = [];
        for (const snip of HTML_SNIPPETS) {
            entries.push({ ...snip, boost: 12 });
        }
        for (const [tag, insert, detail] of HTML_TAGS) {
            entries.push({ label: tag, kind: 'tag', insert, detail });
        }
        return finalizeList(entries, from, cur, prefix);
    }

    // 4. Inside an open HTML tag (attributes): <script  or <script def|
    const insideTagMatch = lineBefore.match(/<([a-zA-Z][a-zA-Z0-9-]*)(?:\s+[^>]*)?\s([a-zA-Z0-9_-]*)$/);
    if (insideTagMatch) {
        const tagName = insideTagMatch[1].toLowerCase();
        const prefix = insideTagMatch[2];
        const from = { line: cur.line, ch: cur.ch - prefix.length };
        const entries = [];
        for (const [label, insert, detail] of (HTML_TAG_ATTRS[tagName] || [])) {
            entries.push({ label, kind: 'attr', insert, detail, boost: 15 });
        }
        const wpSchema = window.wp?.CodeMirror?.htmlSchema;
        const schemaAttrs = wpSchema?.[tagName]?.attrs;
        if (schemaAttrs && typeof schemaAttrs === 'object') {
            for (const attr of Object.keys(schemaAttrs)) {
                entries.push({ label: attr, kind: 'attr', insert: `${attr}="$0"`, detail: `<${tagName}> 属性` });
            }
        }
        for (const [label, insert, detail] of HTML_GLOBAL_ATTRS) {
            entries.push({ label, kind: 'attr', insert, detail });
        }
        return finalizeList(entries, from, cur, prefix);
    }

    // 5. Bare HTML tag / Emmet snippet without '<' (strict prefix only; suppressed inside text prose tags)
    const parentTag = (
        token?.state?.htmlState?.context?.tagName
        || token?.state?.curState?.htmlState?.context?.tagName
        || ''
    ).toLowerCase();
    if (parentTag && TEXT_PROSE_TAGS.has(parentTag)) {
        return null;
    }
    const bareMatch = lineBefore.match(/(?:^|[\s>])([a-zA-Z!][a-zA-Z0-9:!-]*)$/);
    if (bareMatch) {
        const prefix = bareMatch[1];
        const from = { line: cur.line, ch: cur.ch - prefix.length };
        const entries = [];
        for (const snip of HTML_SNIPPETS) {
            entries.push({ ...snip, boost: 15 });
        }
        for (const [tag, insert, detail] of HTML_TAGS) {
            entries.push({ label: tag, kind: 'tag', insert, detail });
        }
        return finalizeList(entries, from, cur, prefix, { strictPrefix: true });
    }

    return null;
}

function getCssHints(cm, cur, lineBefore) {
    // 1. At-rules / :root snippets
    const atMatch = lineBefore.match(/(?:^|[\s{;])([@:][a-zA-Z-]*)$/);
    if (atMatch) {
        const prefix = atMatch[1];
        const from = { line: cur.line, ch: cur.ch - prefix.length };
        return finalizeList(CSS_SNIPPETS, from, cur, prefix);
    }

    // 2. CSS property value after ':'
    const valMatch = lineBefore.match(/([a-zA-Z-]+)\s*:\s*([^;{}]*)$/);
    if (valMatch) {
        const prop = valMatch[1].toLowerCase();
        const rawVal = valMatch[2];
        const wordMatch = rawVal.match(/([a-zA-Z0-9_!-]*)$/);
        const prefix = wordMatch ? wordMatch[1] : '';
        const from = { line: cur.line, ch: cur.ch - prefix.length };
        const entries = [];
        const wpCss = window.wp?.CodeMirror?.hint?.css?.(cm);
        if (Array.isArray(wpCss?.list)) {
            for (const item of wpCss.list) {
                const label = typeof item === 'string' ? item : item?.text;
                if (label) entries.push({ label, kind: 'value', insert: `${label}$0`, detail: prop, boost: 10 });
            }
        }
        for (const val of CSS_COMMON_VALUES) {
            const label = val.replace('$0', '');
            entries.push({
                label,
                kind: 'value',
                insert: val.includes('$0') ? val : `${val}$0`,
                detail: 'CSS 值',
            });
        }
        return finalizeList(entries, from, cur, prefix);
    }

    // 3. CSS property names
    const propMatch = lineBefore.match(/(?:^|[\s{;])([a-zA-Z-][a-zA-Z0-9-]*)$/);
    if (propMatch) {
        const prefix = propMatch[1];
        const from = { line: cur.line, ch: cur.ch - prefix.length };
        const entries = [];
        const wpCss = window.wp?.CodeMirror?.hint?.css?.(cm);
        if (Array.isArray(wpCss?.list)) {
            for (const item of wpCss.list) {
                const label = typeof item === 'string' ? item : item?.text;
                if (label) {
                    entries.push({ label, kind: 'property', insert: `${label}: $0;`, detail: 'CSS 属性' });
                }
            }
        }
        for (const prop of CSS_MODERN_PROPS) {
            entries.push({ label: prop, kind: 'property', insert: `${prop}: $0;`, detail: 'CSS 属性', boost: 8 });
        }
        return finalizeList(entries, from, cur, prefix);
    }

    return null;
}

function getJsHints(cm, cur, lineBefore) {
    // 1. Member access: document.qu| / console.l|
    const memberMatch = lineBefore.match(/([a-zA-Z_$][a-zA-Z0-9_$]*)\.([a-zA-Z0-9_$]*)$/);
    if (memberMatch) {
        const owner = memberMatch[1];
        const prefix = memberMatch[2];
        const from = { line: cur.line, ch: cur.ch - prefix.length };
        const members = JS_MEMBER_HINTS[owner];
        const entries = [];
        if (members) {
            for (const [label, kind, insert, detail] of members) {
                entries.push({ label, kind, insert, detail, boost: 20 });
            }
        }
        const wpJs = window.wp?.CodeMirror?.hint?.javascript?.(cm);
        if (Array.isArray(wpJs?.list)) {
            for (const item of wpJs.list) {
                const label = typeof item === 'string' ? item : item?.text;
                if (label) entries.push({ label, kind: 'property', insert: `${label}$0`, detail: owner });
            }
        }
        return finalizeList(entries, from, cur, prefix);
    }

    // 2. Identifiers, keywords, snippets & DOM globals
    const wordMatch = lineBefore.match(/([a-zA-Z_$][a-zA-Z0-9_$]*)$/);
    const prefix = wordMatch ? wordMatch[1] : '';
    const from = { line: cur.line, ch: cur.ch - prefix.length };
    const entries = [];

    for (const snip of JS_SNIPPETS) {
        entries.push({ ...snip, boost: 18 });
    }
    for (const [label, kind, detail] of JS_GLOBALS) {
        entries.push({ label, kind, insert: `${label}$0`, detail, boost: 12 });
    }
    for (const kw of JS_KEYWORDS) {
        entries.push({ label: kw, kind: 'keyword', insert: `${kw} $0`, detail: '关键字', boost: 6 });
    }
    for (const word of collectBufferWords(cm, prefix)) {
        entries.push({ label: word, kind: 'variable', insert: `${word}$0`, detail: '当前文档' });
    }
    return finalizeList(entries, from, cur, prefix);
}

export function oyisoCodeHint(cm) {
    const cur = cm.getCursor();
    const line = cm.getLine(cur.line) || '';
    const lineBefore = line.slice(0, cur.ch);
    const token = cm.getTokenAt(cur);
    const modeName = getInnerModeName(cm, token);

    if (modeName === 'css') {
        return getCssHints(cm, cur, lineBefore);
    }
    if (modeName === 'javascript') {
        return getJsHints(cm, cur, lineBefore);
    }
    return getHtmlHints(cm, cur, lineBefore, token);
}

export function shouldTriggerIntelliSense(cm, change) {
    if (!change?.origin || (change.origin !== '+input' && !change.origin.startsWith('*compose'))) {
        return false;
    }
    if (!Array.isArray(change.text) || change.text.length !== 1 || change.text[0].length !== 1) {
        return false;
    }
    const ch = change.text[0];
    const cur = cm.getCursor();
    const token = cm.getTokenAt(cur);
    if (token?.type === 'comment') return false;
    const lineBefore = (cm.getLine(cur.line) || '').slice(0, cur.ch);
    if (ch === ' ') {
        return /<[a-zA-Z][a-zA-Z0-9-]*(?:\s+[^>]*)?\s$/.test(lineBefore)
            || /:\s+$/.test(lineBefore);
    }
    if (!/^[a-zA-Z<./:@!=_-]$/.test(ch)) return false;
    if (token?.type === 'string') {
        return /[a-zA-Z0-9_-]+\s*=\s*["'][^"']*$/.test(lineBefore);
    }
    return true;
}
