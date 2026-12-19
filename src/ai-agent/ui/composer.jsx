import { createRoot, flushSync, useEffect, useRef, useState } from '@wordpress/element';
import { Image, X } from 'lucide-react';
import { AgentTooltip, AgentTooltipProvider } from './panel-layout';

const TEXT_EXTENSIONS = ['txt', 'md', 'csv', 'tsv', 'json', 'html', 'htm', 'xml', 'log', 'yaml', 'yml', 'css', 'js', 'ts', 'php', 'sql'];
const VIDEO_EXTENSIONS = ['mp4', 'webm'];
const ALLOWED_EXTENSIONS = ['png', 'jpg', 'jpeg', 'webp', 'gif', 'pdf', ...VIDEO_EXTENSIONS, ...TEXT_EXTENSIONS];
const IMAGE_MIME = /^image\/(png|jpeg|webp|gif)$/;

function isImageMime(mime) {
    return typeof mime === 'string' && IMAGE_MIME.test(mime);
}

function isLocalImage(file) {
    return isImageMime(file?.type) || (!file?.type && /\.(png|jpe?g|webp|gif)$/i.test(file?.name || ''));
}

function formatSize(bytes) {
    return bytes < 1048576
        ? `${Math.max(1, Math.round(bytes / 1024))} KB`
        : `${(bytes / 1048576).toFixed(1)} MB`;
}

function syncUpdate(fn) {
    try {
        flushSync(fn);
    } catch {
        fn();
    }
}

function DraftAttachments({ items, disabled, getUrl, onRemove }) {
    return items.map((file, index) => {
        const previewable = !!window.oyisoAgentFilePreview?.canLocal(file);
        const image = isLocalImage(file);
        const ext = file.name.split('.').pop()?.toLowerCase() || '';
        const imageUrl = image ? getUrl(file) : '';
        const content = (
            <>
                {image && imageUrl ? <img alt="" src={imageUrl} /> : null}
                {!image ? (
                    <>
                        <span data-tooltip-ellipsis="">{file.name}</span>
                        <small>{formatSize(file.size)}</small>
                    </>
                ) : null}
                {VIDEO_EXTENSIONS.includes(ext) ? <small>视频 · 仅预览</small> : null}
            </>
        );
        return (
            <div key={`${file.name}:${file.size}:${file.lastModified}:${index}`} className={`oyiso-agent-attachment${image ? ' is-image' : ''}`}>
                {previewable ? (
                    <AgentTooltip content={file.name} side="top" onlyWhenTruncated={!image}>
                        <button
                            type="button"
                            className="oyiso-agent-attachment-preview"
                            disabled={disabled}
                            aria-label={`预览待发送附件：${file.name}`}
                            onClick={event => window.oyisoAgentFilePreview.openLocal(file, event.currentTarget)}
                        >
                            {content}
                        </button>
                    </AgentTooltip>
                ) : (
                    <AgentTooltip content={file.name} side="top" onlyWhenTruncated={!image}>
                        <span className="oyiso-agent-attachment-preview">{content}</span>
                    </AgentTooltip>
                )}
                <AgentTooltip content={`移除附件：${file.name}`} side="top" disabled={disabled}>
                    <button
                        type="button"
                        className="oyiso-agent-icon-button oyiso-agent-attachment-remove"
                        aria-label={`移除附件：${file.name}`}
                        disabled={disabled}
                        onClick={() => onRemove(index)}
                    >
                        <X aria-hidden="true" />
                    </button>
                </AgentTooltip>
            </div>
        );
    });
}

function MessageThumbnail({ file, composer }) {
    const thumbRef = useRef(null);
    const [src, setSrc] = useState(() => composer?.getThumbnailUrl(file.id) || '');
    const [loaded, setLoaded] = useState(false);

    useEffect(() => {
        if (!composer) return;
        const existing = composer.getThumbnailUrl(file.id);
        if (existing) {
            if (existing !== src) setSrc(existing);
            return;
        }
        let active = true;
        const cancel = composer.observeThumbnail(thumbRef.current, file, nextUrl => {
            if (active && nextUrl) setSrc(nextUrl);
        });
        return () => {
            active = false;
            cancel?.();
        };
    }, [file.id, composer]);

    return (
        <span className="oyiso-agent-message-thumb" aria-hidden="true" ref={thumbRef}>
            <span hidden={loaded}>
                <Image aria-hidden="true" />
            </span>
            <img
                alt=""
                width={64}
                height={64}
                hidden={!loaded}
                decoding="async"
                src={src || undefined}
                onLoad={() => syncUpdate(() => setLoaded(true))}
                onError={() => syncUpdate(() => setLoaded(false))}
            />
        </span>
    );
}

function MessageAttachmentButton({ file, composer }) {
    const [downloading, setDownloading] = useState(false);
    const previewable = !!window.oyisoAgentFilePreview?.can(file);
    const isImage = !file.deleted && isImageMime(file.mime);
    const label = `${file.name} · ${file.deleted ? '已删除' : formatSize(file.size)}${!file.deleted && file.mime?.startsWith('video/') ? ' · 仅预览' : ''}`;
    const tooltip = file.deleted ? '附件已删除' : `${previewable ? '预览' : '下载'}附件：${file.name}`;

    async function handleClick(event) {
        const button = event.currentTarget;
        if (previewable) {
            window.oyisoAgentFilePreview.open(file, composer.api, button, composer.getThumbnailBlob(file.id));
            return;
        }
        setDownloading(true);
        try {
            const data = await composer.api(`files/${file.id}`);
            const bytes = Uint8Array.from(atob(data.data), char => char.charCodeAt(0));
            const url = URL.createObjectURL(new Blob([bytes], { type: data.mime }));
            const link = document.createElement('a');
            link.href = url;
            link.download = data.name;
            document.body.append(link);
            link.click();
            link.remove();
            setTimeout(() => URL.revokeObjectURL(url), 60000);
        } catch (error) {
            composer.notice(error.message, true);
        } finally {
            setDownloading(false);
        }
    }

    const button = (
        <button
            type="button"
            className={isImage ? 'is-image' : undefined}
            aria-label={tooltip}
            disabled={!!file.deleted || downloading}
            onClick={handleClick}
        >
            {isImage ? (
                <MessageThumbnail file={file} composer={composer} />
            ) : (
                <span className="oyiso-agent-message-file-label" data-tooltip-ellipsis="">{label}</span>
            )}
        </button>
    );

    if (file.deleted) {
        return (
            <AgentTooltip content={tooltip} side="top" allowDisabled onlyWhenTruncated={!isImage}>
                <span className="oyiso-agent-tooltip-anchor">{button}</span>
            </AgentTooltip>
        );
    }

    return (
        <AgentTooltip content={tooltip} side="top" disabled={downloading} onlyWhenTruncated={!isImage}>
            {button}
        </AgentTooltip>
    );
}

export function MessageAttachments({ attachments, composer }) {
    if (!attachments?.length || !composer) return null;
    return (
        <div className="oyiso-agent-message-attachments">
            {attachments.map((file, index) => (
                <MessageAttachmentButton
                    key={file.id ?? `${file.name}-${index}`}
                    file={file}
                    composer={composer}
                />
            ))}
        </div>
    );
}

export function createAgentComposer({ panel, prompt, key, api, notice }) {
    const input = panel.querySelector('[data-agent-file]');
    const trigger = panel.querySelector('[data-agent-attach]');
    const previews = panel.querySelector('[data-agent-attachments]');
    const area = panel.querySelector('.oyiso-agent-composer');
    const previewsRoot = createRoot(previews);

    const drafts = new Map();
    const draftUrls = new Map();
    const thumbnails = new Map();
    const pendingObservers = new Map();
    let current = 0;
    let disabled = !!prompt.disabled;
    let lastComposerHeight = 0;
    let lastComposerWidth = 0;

    const observer = window.IntersectionObserver
        ? new IntersectionObserver(entries => {
            for (const entry of entries) {
                if (entry.isIntersecting) {
                    observer.unobserve(entry.target);
                    const record = pendingObservers.get(entry.target);
                    pendingObservers.delete(entry.target);
                    record?.loader?.();
                }
            }
        }, { root: panel.querySelector('.oyiso-agent-scroll'), rootMargin: '80px' })
        : null;

    const maxFile = window.oyisoAgent.attachmentMaxFile || 4194304;
    const maxImage = window.oyisoAgent.attachmentMaxImage || maxFile;
    const maxVideo = window.oyisoAgent.attachmentMaxVideo || 20971520;
    const maxTotal = window.oyisoAgent.attachmentMaxTotal || 33554432;
    const textPreview = window.oyisoAgent.attachmentTextPreview || 12000;

    const db = window.indexedDB
        ? new Promise(resolve => {
            const request = indexedDB.open('oyiso-agent-attachment-drafts', 1);
            request.onupgradeneeded = () => request.result.createObjectStore('drafts');
            request.onsuccess = () => resolve(request.result);
            request.onerror = () => resolve(null);
        })
        : Promise.resolve(null);

    const files = () => drafts.get(current) || [];

    function persist(id) {
        const items = drafts.get(id) || [];
        db.then(database => {
            if (!database) return;
            try {
                const store = database.transaction('drafts', 'readwrite').objectStore('drafts');
                if (items.length) store.put(items, `${key}:${id}`);
                else store.delete(`${key}:${id}`);
            } catch { /* In-memory drafts remain usable. */ }
        });
    }

    function syncInset(forcePinned = false) {
        const scroll = panel.querySelector('.oyiso-agent-scroll');
        const pinned = forcePinned === true || !!(scroll && scroll.scrollHeight - scroll.scrollTop - scroll.clientHeight < 90);
        const rect = area.getBoundingClientRect();
        const measured = Math.ceil(rect.height || area.offsetHeight || 0);
        if (rect.width > 0) lastComposerWidth = Math.round(rect.width);
        if (measured > 0 && measured !== lastComposerHeight) {
            lastComposerHeight = measured;
            panel.style.setProperty('--oyiso-agent-composer-height', `${measured}px`);
        }
        if (pinned && scroll) scroll.scrollTop = scroll.scrollHeight;
    }

    function resize(forcePinned = false) {
        const scroll = panel.querySelector('.oyiso-agent-scroll');
        const pinned = forcePinned === true || !!(scroll && scroll.scrollHeight - scroll.scrollTop - scroll.clientHeight < 90);
        prompt.style.height = '0px';
        const style = getComputedStyle(prompt);
        const min = parseFloat(style.minHeight) || 21;
        const max = parseFloat(style.maxHeight) || 160;
        const height = Math.max(min, Math.min(prompt.scrollHeight + 2, max));
        prompt.style.height = `${height}px`;
        prompt.style.overflowY = prompt.scrollHeight + 2 > max ? 'auto' : 'hidden';
        syncInset(pinned);
    }

    function getDraftUrl(file) {
        if (!URL.createObjectURL) return '';
        let url = draftUrls.get(file);
        if (!url) {
            url = URL.createObjectURL(file);
            draftUrls.set(file, url);
        }
        return url;
    }

    function pruneDraftUrls(activeFiles) {
        const activeSet = new Set(activeFiles);
        for (const [file, url] of draftUrls) {
            if (!activeSet.has(file)) {
                URL.revokeObjectURL?.(url);
                draftUrls.delete(file);
            }
        }
    }

    function removeAt(index) {
        drafts.set(current, files().filter((_, i) => i !== index));
        persist(current);
        render();
    }

    function render() {
        const scroll = panel.querySelector('.oyiso-agent-scroll');
        const pinned = !!(scroll && scroll.scrollHeight - scroll.scrollTop - scroll.clientHeight < 90);
        const items = files();
        pruneDraftUrls(items);
        previews.hidden = !items.length;
        syncUpdate(() => {
            previewsRoot.render(
                <AgentTooltipProvider>
                    <DraftAttachments
                        items={items}
                        disabled={disabled}
                        getUrl={getDraftUrl}
                        onRemove={removeAt}
                    />
                </AgentTooltipProvider>
            );
        });
        resize(pinned);
    }

    function setDisabled(nextDisabled) {
        const flag = !!nextDisabled;
        if (flag === disabled) return;
        disabled = flag;
        if (files().length) render();
    }

    function add(incoming) {
        if (trigger.disabled || prompt.disabled) return;
        const items = [...files()];
        let message = '';
        for (const file of incoming) {
            const extension = file.name.split('.').pop().toLowerCase();
            if (!ALLOWED_EXTENSIONS.includes(extension)) {
                message = '支持图片、MP4、WebM、PDF 和常见文本文件。';
                continue;
            }
            const limit = VIDEO_EXTENSIONS.includes(extension)
                ? maxVideo
                : ['png', 'jpg', 'jpeg', 'webp', 'gif'].includes(extension)
                    ? maxImage
                    : maxFile;
            if (!file.size) {
                message = `${file.name} 是空文件，请重新选择。`;
                continue;
            }
            if (file.size > limit) {
                message = `${file.name} 超过大小限制：此类文件最多 ${formatSize(limit)}，当前为 ${formatSize(file.size)}。`;
                continue;
            }
            if (items.some(item => item.name === file.name && item.size === file.size && item.lastModified === file.lastModified)) {
                continue;
            }
            if (items.length >= 5 || items.reduce((sum, item) => sum + item.size, file.size) > maxTotal) {
                message = `每次最多 5 个附件，总大小不超过 ${formatSize(maxTotal)}。`;
                break;
            }
            items.push(file);
        }
        drafts.set(current, items);
        persist(current);
        render();
        const hints = [];
        if (items.some(file => VIDEO_EXTENSIONS.includes(file.name.split('.').pop().toLowerCase()))) {
            hints.push('视频支持保存和在线预览，暂不支持模型分析。');
        }
        if (items.some(file => TEXT_EXTENSIONS.includes(file.name.split('.').pop().toLowerCase()) && file.size > textPreview)) {
            hints.push('较大的文本会先读取开头预览，再按需查找或分段读取。');
        }
        notice(message || hints.join(' '), !!message);
    }

    async function switchTo(id) {
        if (current !== id) syncFiles([]);
        current = id;
        render();
        if (drafts.has(id)) return;
        const database = await db;
        if (!database) return;
        try {
            const request = database.transaction('drafts').objectStore('drafts').get(`${key}:${id}`);
            request.onsuccess = () => {
                if (drafts.has(id)) return;
                const saved = request.result;
                drafts.set(id, Array.isArray(saved) ? saved.filter(file => file instanceof Blob) : []);
                if (current === id) render();
            };
        } catch { /* Storage is optional. */ }
    }

    function clear(id) {
        drafts.set(id, []);
        persist(id);
        if (id === current) render();
    }

    function syncFiles(attachments) {
        const keep = new Set(attachments.filter(file => !file.deleted && isImageMime(file.mime)).map(file => file.id));
        if (observer) {
            for (const [node, record] of pendingObservers) {
                if (!node.isConnected || !keep.has(record.id)) {
                    observer.unobserve(node);
                    pendingObservers.delete(node);
                }
            }
        }
        for (const [id, entry] of thumbnails) {
            if (!keep.has(id)) {
                entry.controller.abort();
                if (entry.url) URL.revokeObjectURL(entry.url);
                thumbnails.delete(id);
            }
        }
    }

    function loadThumbnail(file, onReady) {
        if (!thumbnails.has(file.id)) {
            thumbnails.set(file.id, { controller: new AbortController() });
        }
        const entry = thumbnails.get(file.id);
        if (!entry.promise) {
            entry.promise = (async () => {
                try {
                    const data = await api(`files/${file.id}`, { signal: entry.controller.signal });
                    if (entry.controller.signal.aborted || thumbnails.get(file.id) !== entry || !isImageMime(data.mime)) return;
                    const bytes = Uint8Array.from(atob(data.data), char => char.charCodeAt(0));
                    entry.blob = new Blob([bytes], { type: data.mime });
                    entry.url = URL.createObjectURL(entry.blob);
                } catch {
                    if (!entry.controller.signal.aborted && thumbnails.get(file.id) === entry) thumbnails.delete(file.id);
                }
            })();
        }
        entry.promise.then(() => {
            if (thumbnails.get(file.id) === entry && entry.url) {
                onReady(entry.url);
            }
        });
    }

    function observeThumbnail(node, file, onReady) {
        if (!node) return undefined;
        let cancelled = false;
        const triggerLoad = () => {
            if (cancelled || !node.isConnected) return;
            loadThumbnail(file, url => {
                if (!cancelled && node.isConnected) onReady(url);
            });
        };
        if (observer) {
            pendingObservers.set(node, { id: file.id, loader: triggerLoad });
            observer.observe(node);
            return () => {
                cancelled = true;
                pendingObservers.delete(node);
                observer.unobserve(node);
            };
        }
        Promise.resolve().then(triggerLoad);
        return () => { cancelled = true; };
    }

    trigger.addEventListener('click', () => input.click());
    input.addEventListener('change', event => {
        event.stopPropagation();
        add([...input.files]);
        input.value = '';
    });
    prompt.addEventListener('paste', event => {
        const incoming = [...(event.clipboardData?.files || [])];
        if (!incoming.length) return;
        event.preventDefault();
        const text = event.clipboardData.getData('text/plain');
        if (text && !prompt.disabled) {
            const available = prompt.maxLength - prompt.value.length + prompt.selectionEnd - prompt.selectionStart;
            prompt.setRangeText(text.slice(0, Math.max(0, available)), prompt.selectionStart, prompt.selectionEnd, 'end');
            prompt.dispatchEvent(new Event('input', { bubbles: true }));
        }
        add(incoming);
    });
    area.addEventListener('pointerdown', event => {
        if (event.button !== 0 || prompt.disabled || event.target.closest('button, a, input, textarea, select, label, [role="button"], [contenteditable]')) return;
        event.preventDefault();
        prompt.focus({ preventScroll: true });
    });
    area.addEventListener('dragover', event => {
        if ([...(event.dataTransfer?.types || [])].includes('Files')) event.preventDefault();
    });
    area.addEventListener('drop', event => {
        if (!event.dataTransfer?.files.length) return;
        event.preventDefault();
        add([...event.dataTransfer.files]);
    });
    prompt.addEventListener('input', () => resize());
    window.addEventListener('resize', () => resize());
    panel.addEventListener('oyiso-agent-layout-sync', () => resize());
    if (window.ResizeObserver) {
        new ResizeObserver(() => {
            const rect = area.getBoundingClientRect();
            const width = Math.round(rect.width || 0);
            if (width > 0 && width !== lastComposerWidth) {
                lastComposerWidth = width;
                resize();
            } else {
                syncInset();
            }
        }).observe(area);
    }
    syncInset(false);
    window.addEventListener('pagehide', event => {
        if (event.persisted) return;
        syncFiles([]);
        pruneDraftUrls([]);
    });

    return {
        api,
        notice,
        files,
        switchTo,
        clear,
        resize,
        syncInset,
        syncFiles,
        setDisabled,
        size: formatSize,
        getThumbnailUrl: id => thumbnails.get(id)?.url || '',
        getThumbnailBlob: id => thumbnails.get(id)?.blob,
        observeThumbnail,
    };
}
