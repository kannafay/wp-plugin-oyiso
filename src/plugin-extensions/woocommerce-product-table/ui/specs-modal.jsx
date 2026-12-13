import { useEffect, useMemo, useRef, useState } from '@wordpress/element';
import { ArrowUpRight, Check, Copy, Image as ImageIcon } from 'lucide-react';
import { OverlayScrollBox } from '../../../admin/ui/scrollbar';
import { SettingsTooltip } from '../../../admin/ui/form-controls';
import { OptModalDialog, joinClasses } from './controls';
import { copyToClipboard } from './exporters';

function normalizeSpecValues(spec) {
    if (Array.isArray(spec?.values) && spec.values.length > 0) {
        return spec.values.map(v => String(v ?? '').trim()).filter(Boolean);
    }
    const raw = String(spec?.value ?? '').trim();
    if (!raw) return [];
    return raw.split(/[，,、；;]+/u).map(s => s.trim()).filter(Boolean);
}

/**
 * Clean Oyiso modal/drawer for viewing & copying product specifications
 * without ever expanding table row heights.
 */
export function SpecsModal({ product, isAdmin = false, onClose, onToast }) {
    const [copiedKey, setCopiedKey] = useState('');
    const lastProductRef = useRef(null);
    if (product) {
        lastProductRef.current = product;
    }
    const displayProduct = product || lastProductRef.current;

    useEffect(() => {
        if (product) setCopiedKey('');
    }, [product]);

    const groups = useMemo(() => {
        if (!displayProduct?.specs_items?.length) return [];
        return displayProduct.specs_items.map((item, idx) => {
            const values = normalizeSpecValues(item);
            return {
                key: `${idx}-${item.label || 'spec'}`,
                label: item.label || '规格',
                value: item.value || values.join('，'),
                values,
                raw: item.raw || (item.label ? `${item.label}: ${values.join('，')}` : values.join('，')),
            };
        });
    }, [displayProduct]);

    const singleSpecs = useMemo(() => groups.filter(g => g.values.length <= 1), [groups]);
    const multiSpecs = useMemo(() => groups.filter(g => g.values.length > 1), [groups]);

    const triggerCopy = async (key, text, toastMessage) => {
        const ok = await copyToClipboard(text);
        if (ok) {
            setCopiedKey(key);
            onToast?.(toastMessage, 'success');
            window.setTimeout(() => {
                setCopiedKey(prev => (prev === key ? '' : prev));
            }, 1400);
        } else {
            onToast?.('复制失败，请检查剪贴板权限', 'error');
        }
    };

    const handleCopyAll = () => {
        if (!groups.length) return;
        const text = groups.map(g => g.raw).join('\n');
        triggerCopy('__all__', text, '已复制全部规格');
    };

    const open = Boolean(product);
    const totalOptions = groups.reduce((acc, g) => acc + Math.max(1, g.values.length), 0);

    const headerLeading = displayProduct ? (
        displayProduct.cover_url ? (
            <div className="opt-specs-modal-thumb">
                <img src={displayProduct.cover_thumb_url || displayProduct.cover_url} alt={displayProduct.name} />
            </div>
        ) : (
            <span className="opt-specs-modal-thumb opt-specs-modal-thumb--empty" aria-hidden="true">
                <ImageIcon size={15} strokeWidth={1.7} />
            </span>
        )
    ) : null;

    const subtitle = displayProduct ? (
        <span className="opt-specs-modal-meta">
            <span className="opt-id">#{displayProduct.product_id}</span>
            {displayProduct.variation_count > 0 ? <span>{displayProduct.variation_count} 变体</span> : null}
            <span>{groups.length} 组规格 · {totalOptions} 项</span>
        </span>
    ) : null;

    return (
        <OptModalDialog
            open={open}
            onRequestClose={onClose}
            title={displayProduct?.name || '产品规格'}
            subtitle={subtitle}
            headerLeading={headerLeading}
            size="md"
            id="oyiso-opt-specs-modal"
            bodyClassName="opt-specs-modal-body"
            footer={(
                <>
                    {isAdmin && displayProduct?.edit_url ? (
                        <a
                            href={displayProduct.edit_url}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="opt-btn opt-btn--ghost opt-modal-footer-start"
                        >
                            <span>后台编辑</span>
                            <ArrowUpRight size={13} strokeWidth={2} aria-hidden="true" />
                        </a>
                    ) : null}
                    <button type="button" className="opt-btn" onClick={onClose}>
                        关闭
                    </button>
                    <button
                        type="button"
                        className="opt-btn opt-btn--primary"
                        disabled={!groups.length}
                        onClick={handleCopyAll}
                    >
                        {copiedKey === '__all__'
                            ? <Check size={14} strokeWidth={2.2} aria-hidden="true" />
                            : <Copy size={14} strokeWidth={2} aria-hidden="true" />}
                        <span>{copiedKey === '__all__' ? '已复制全部' : '复制全部规格'}</span>
                    </button>
                </>
            )}
        >
            <OverlayScrollBox
                className="opt-specs-modal-scroll"
                viewportClassName="opt-specs-modal-viewport"
                contentClassName="opt-specs-modal-content"
            >
                {singleSpecs.length > 0 ? (
                    <div className="opt-specs-kv-grid">
                        {singleSpecs.map(group => {
                            const isCopied = copiedKey === group.key;
                            return (
                                <button
                                    key={group.key}
                                    type="button"
                                    className={joinClasses('opt-specs-kv-card', isCopied && 'is-copied')}
                                    onClick={() => triggerCopy(group.key, group.value, `已复制 ${group.label}: ${group.value}`)}
                                >
                                    <span className="opt-specs-kv-label">{group.label}</span>
                                    <span className="opt-specs-kv-val-row">
                                        <span className="opt-specs-kv-val">{group.value}</span>
                                        <span className="opt-specs-kv-copy" aria-hidden="true">
                                            {isCopied
                                                ? <Check size={12.5} strokeWidth={2.3} />
                                                : <Copy size={12} strokeWidth={1.9} />}
                                        </span>
                                    </span>
                                </button>
                            );
                        })}
                    </div>
                ) : null}

                {multiSpecs.map(group => {
                    const groupCopied = copiedKey === group.key;
                    return (
                        <section key={group.key} className="opt-specs-group">
                            <div className="opt-specs-group-head">
                                <div className="opt-specs-group-title">
                                    <span>{group.label}</span>
                                    <span className="opt-specs-group-count opt-tabular">{group.values.length}</span>
                                </div>
                                <SettingsTooltip content={`复制全部 ${group.label}`} side="left">
                                    <button
                                        type="button"
                                        className={joinClasses('opt-specs-group-copy', groupCopied && 'is-copied')}
                                        onClick={() => triggerCopy(group.key, group.raw, `已复制 ${group.label}`)}
                                    >
                                        {groupCopied
                                            ? <Check size={12.5} strokeWidth={2.3} aria-hidden="true" />
                                            : <Copy size={12.5} strokeWidth={2} aria-hidden="true" />}
                                        <span>{groupCopied ? '已复制' : '复制'}</span>
                                    </button>
                                </SettingsTooltip>
                            </div>
                            <div className="opt-specs-chip-grid">
                                {group.values.map((val, idx) => {
                                    const chipKey = `${group.key}::${idx}`;
                                    const chipCopied = copiedKey === chipKey;
                                    return (
                                        <button
                                            key={chipKey}
                                            type="button"
                                            className={joinClasses('opt-specs-value-chip', chipCopied && 'is-copied')}
                                            onClick={() => triggerCopy(chipKey, val, `已复制 ${val}`)}
                                        >
                                            <span>{val}</span>
                                            {chipCopied ? <Check size={11.5} strokeWidth={2.4} aria-hidden="true" /> : null}
                                        </button>
                                    );
                                })}
                            </div>
                        </section>
                    );
                })}
            </OverlayScrollBox>
        </OptModalDialog>
    );
}
