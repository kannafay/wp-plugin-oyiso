import { LoaderCircle } from 'lucide-react';

function EmptyIllustration({ kind }) {
    if (kind === 'conversations') {
        return (
            <svg className="oyiso-empty-state-art" width="64" height="52" viewBox="0 0 64 52" fill="none" aria-hidden="true">
                <rect x="6" y="7" width="34" height="24" rx="7" fill="var(--oyiso-muted, #f0f4fa)" stroke="var(--oyiso-input, #d4deec)" strokeWidth="1.5" />
                <path d="M14 16H30" stroke="var(--oyiso-muted-fg, #76829a)" strokeWidth="1.6" strokeLinecap="round" strokeOpacity="0.45" />
                <path d="M14 22H24" stroke="var(--oyiso-muted-fg, #76829a)" strokeWidth="1.6" strokeLinecap="round" strokeOpacity="0.3" />
                <path d="M24 23C24 19.134 27.134 16 31 16H51C54.866 16 58 19.134 58 23V34C58 37.866 54.866 41 51 41H45L39 46V41H31C27.134 41 24 37.866 24 34V23Z" fill="var(--oyiso-bg, #fff)" stroke="var(--oyiso-color-primary, #3858e9)" strokeOpacity="0.45" strokeWidth="1.5" strokeLinejoin="round" />
                <circle cx="35.5" cy="28.5" r="1.6" fill="var(--oyiso-color-primary, #3858e9)" fillOpacity="0.5" />
                <circle cx="41" cy="28.5" r="1.6" fill="var(--oyiso-color-primary, #3858e9)" fillOpacity="0.5" />
                <circle cx="46.5" cy="28.5" r="1.6" fill="var(--oyiso-color-primary, #3858e9)" fillOpacity="0.5" />
            </svg>
        );
    }

    if (kind === 'files') {
        return (
            <svg className="oyiso-empty-state-art" width="64" height="52" viewBox="0 0 64 52" fill="none" aria-hidden="true">
                <path d="M10 14C10 11.7909 11.7909 10 14 10H24.5L28.5 14H50C52.2091 14 54 15.7909 54 18V38C54 40.2091 52.2091 42 50 42H14C11.7909 42 10 40.2091 10 38V14Z" fill="var(--oyiso-muted, #f0f4fa)" stroke="var(--oyiso-input, #d4deec)" strokeWidth="1.5" strokeLinejoin="round" />
                <rect x="20" y="18" width="24" height="20" rx="4" fill="var(--oyiso-bg, #fff)" stroke="var(--oyiso-color-primary, #3858e9)" strokeOpacity="0.45" strokeWidth="1.5" />
                <path d="M26 25H38" stroke="var(--oyiso-color-primary, #3858e9)" strokeOpacity="0.45" strokeWidth="1.6" strokeLinecap="round" />
                <path d="M26 30.5H34" stroke="var(--oyiso-muted-fg, #76829a)" strokeOpacity="0.4" strokeWidth="1.6" strokeLinecap="round" />
            </svg>
        );
    }

    if (kind === 'providers') {
        return (
            <svg className="oyiso-empty-state-art" width="64" height="52" viewBox="0 0 64 52" fill="none" aria-hidden="true">
                <rect x="8" y="13" width="20" height="26" rx="6" fill="var(--oyiso-muted, #f0f4fa)" stroke="var(--oyiso-input, #d4deec)" strokeWidth="1.5" />
                <rect x="36" y="13" width="20" height="26" rx="6" fill="var(--oyiso-bg, #fff)" stroke="var(--oyiso-color-primary, #3858e9)" strokeOpacity="0.45" strokeWidth="1.5" />
                <path d="M28 26H36" stroke="var(--oyiso-color-primary, #3858e9)" strokeOpacity="0.55" strokeWidth="1.6" strokeDasharray="2.5 2.5" strokeLinecap="round" />
                <circle cx="18" cy="22" r="2.2" fill="var(--oyiso-muted-fg, #76829a)" fillOpacity="0.45" />
                <path d="M14 29.5H22" stroke="var(--oyiso-muted-fg, #76829a)" strokeOpacity="0.35" strokeWidth="1.6" strokeLinecap="round" />
                <circle cx="46" cy="22" r="2.2" fill="var(--oyiso-color-primary, #3858e9)" fillOpacity="0.55" />
                <path d="M42 29.5H50" stroke="var(--oyiso-color-primary, #3858e9)" strokeOpacity="0.35" strokeWidth="1.6" strokeLinecap="round" />
            </svg>
        );
    }

    if (kind === 'tools') {
        return (
            <svg className="oyiso-empty-state-art" width="64" height="52" viewBox="0 0 64 52" fill="none" aria-hidden="true">
                <rect x="11" y="9" width="18" height="15" rx="4.5" fill="var(--oyiso-muted, #f0f4fa)" stroke="var(--oyiso-input, #d4deec)" strokeWidth="1.5" />
                <rect x="35" y="9" width="18" height="15" rx="4.5" fill="var(--oyiso-bg, #fff)" stroke="var(--oyiso-color-primary, #3858e9)" strokeOpacity="0.45" strokeWidth="1.5" />
                <rect x="11" y="28" width="18" height="15" rx="4.5" fill="var(--oyiso-bg, #fff)" stroke="var(--oyiso-color-primary, #3858e9)" strokeOpacity="0.45" strokeWidth="1.5" />
                <rect x="35" y="28" width="18" height="15" rx="4.5" fill="var(--oyiso-muted, #f0f4fa)" stroke="var(--oyiso-input, #d4deec)" strokeWidth="1.5" />
                <path d="M44 13.5V19.5M41 16.5H47" stroke="var(--oyiso-color-primary, #3858e9)" strokeOpacity="0.55" strokeWidth="1.6" strokeLinecap="round" />
                <circle cx="20" cy="35.5" r="2.5" stroke="var(--oyiso-color-primary, #3858e9)" strokeOpacity="0.5" strokeWidth="1.5" />
            </svg>
        );
    }

    if (kind === 'shield') {
        return (
            <svg className="oyiso-empty-state-art" width="64" height="52" viewBox="0 0 64 52" fill="none" aria-hidden="true">
                <circle cx="32" cy="26" r="19" fill="var(--oyiso-muted, #f0f4fa)" />
                <path d="M32 10L45 15.2V25.5C45 33.4 39.4 39.8 32 42C24.6 39.8 19 33.4 19 25.5V15.2L32 10Z" fill="var(--oyiso-bg, #fff)" stroke="var(--oyiso-color-primary, #3858e9)" strokeOpacity="0.5" strokeWidth="1.5" strokeLinejoin="round" />
                <path d="M26.5 26L30.2 29.7L37.8 22.1" stroke="var(--oyiso-color-primary, #3858e9)" strokeOpacity="0.65" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
            </svg>
        );
    }

    if (kind === 'archive') {
        return (
            <svg className="oyiso-empty-state-art" width="64" height="52" viewBox="0 0 64 52" fill="none" aria-hidden="true">
                <rect x="10" y="13" width="44" height="29" rx="7" fill="var(--oyiso-muted, #f0f4fa)" stroke="var(--oyiso-input, #d4deec)" strokeWidth="1.5" />
                <path d="M12 29H23L26 33.5H38L41 29H52V35C52 38.3137 49.3137 41 46 41H18C14.6863 41 12 38.3137 12 35V29Z" fill="var(--oyiso-bg, #fff)" stroke="var(--oyiso-color-primary, #3858e9)" strokeOpacity="0.45" strokeWidth="1.5" strokeLinejoin="round" />
                <path d="M24 21H40" stroke="var(--oyiso-muted-fg, #76829a)" strokeOpacity="0.4" strokeWidth="1.6" strokeLinecap="round" />
            </svg>
        );
    }

    return (
        <svg className="oyiso-empty-state-art" width="64" height="52" viewBox="0 0 64 52" fill="none" aria-hidden="true">
            <rect x="13" y="9" width="38" height="34" rx="7" fill="var(--oyiso-muted, #f0f4fa)" stroke="var(--oyiso-input, #d4deec)" strokeWidth="1.5" />
            <rect x="19" y="15" width="26" height="22" rx="4" fill="var(--oyiso-bg, #fff)" stroke="var(--oyiso-color-primary, #3858e9)" strokeOpacity="0.42" strokeWidth="1.5" />
            <path d="M25 23H39" stroke="var(--oyiso-color-primary, #3858e9)" strokeOpacity="0.45" strokeWidth="1.6" strokeLinecap="round" />
            <path d="M25 29H34" stroke="var(--oyiso-muted-fg, #76829a)" strokeOpacity="0.4" strokeWidth="1.6" strokeLinecap="round" />
        </svg>
    );
}

export function SettingsEmptyState({
    illustration = 'default',
    title,
    compact = false,
    loading = false,
    className = '',
}) {
    const classes = [
        'oyiso-empty-state',
        compact ? 'is-compact' : '',
        loading ? 'is-loading' : '',
        className,
    ].filter(Boolean).join(' ');

    return (
        <div className={classes}>
            {loading ? (
                <span className="oyiso-empty-state-loader" aria-hidden="true">
                    <LoaderCircle size={20} strokeWidth={1.8} className="oyiso-settings-spinner" />
                </span>
            ) : (
                <EmptyIllustration kind={illustration} />
            )}
            <p className="oyiso-empty-state-text">{title}</p>
        </div>
    );
}
