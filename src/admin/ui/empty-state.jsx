import { LoaderCircle } from 'lucide-react';

function EmptyIllustration({ kind }) {
    const primary = 'var(--oyiso-color-primary, #3858e9)';
    const primaryMid = 'color-mix(in srgb, var(--oyiso-color-primary, #3858e9) 62%, #ffffff)';
    const primaryLight = 'color-mix(in srgb, var(--oyiso-color-primary, #3858e9) 32%, #ffffff)';
    const primarySoft = 'color-mix(in srgb, var(--oyiso-color-primary, #3858e9) 10%, #ffffff)';
    const primaryWash = 'color-mix(in srgb, var(--oyiso-color-primary, #3858e9) 6%, #ffffff)';

    const neutralFloor = '#EFEFF1';
    const neutralSurface = '#F4F4F5';
    const neutralBorder = '#D4D4D8';
    const neutralStroke = '#A1A1AA';
    const neutralFill = '#E4E4E7';

    const common = {
        className: 'oyiso-empty-state-art',
        width: 112,
        height: 84,
        viewBox: '0 0 112 84',
        fill: 'none',
        shapeRendering: 'geometricPrecision',
        'aria-hidden': 'true',
    };

    if (kind === 'conversations') {
        return (
            <svg {...common}>
                <ellipse cx="56" cy="73" rx="34" ry="5" fill={neutralFloor} />
                <circle cx="21" cy="24" r="2.2" fill={neutralBorder} />
                <circle cx="92" cy="19" r="2.6" fill={primaryLight} />
                <path d="M90 54L92 56L90 58L88 56L90 54Z" fill={primaryMid} />
                <rect x="16" y="14" width="50" height="33" rx="9" fill={neutralSurface} stroke={neutralBorder} strokeWidth="1.6" />
                <path d="M26 26H52" stroke={neutralStroke} strokeWidth="2" strokeLinecap="round" />
                <path d="M26 34H42" stroke={neutralBorder} strokeWidth="2" strokeLinecap="round" />
                <path d="M40 31C40 25.477 44.477 21 50 21H82C87.523 21 92 25.477 92 31V48C92 53.523 87.523 58 82 58H72L63 66V58H50C44.477 58 40 53.523 40 48V31Z" fill="#FFFFFF" stroke={primary} strokeWidth="1.8" strokeLinejoin="round" />
                <circle cx="57" cy="39.5" r="2.5" fill={primary} />
                <circle cx="66" cy="39.5" r="2.5" fill={primaryMid} />
                <circle cx="75" cy="39.5" r="2.5" fill={primaryLight} />
            </svg>
        );
    }

    if (kind === 'files') {
        return (
            <svg {...common}>
                <ellipse cx="56" cy="73" rx="34" ry="5" fill={neutralFloor} />
                <circle cx="22" cy="20" r="2.2" fill={primaryLight} />
                <circle cx="91" cy="24" r="2.2" fill={neutralBorder} />
                <path d="M21 23C21 19.686 23.686 17 27 17H42L47 22H85C88.314 22 91 24.686 91 28V58C91 61.314 88.314 64 85 64H27C23.686 64 21 61.314 21 58V23Z" fill={neutralSurface} stroke={neutralBorder} strokeWidth="1.6" strokeLinejoin="round" />
                <rect x="35" y="27" width="42" height="31" rx="6" fill="#FFFFFF" stroke={primary} strokeWidth="1.8" />
                <path d="M44 38H68" stroke={primary} strokeWidth="2" strokeLinecap="round" />
                <path d="M44 46H61" stroke={neutralStroke} strokeWidth="2" strokeLinecap="round" />
                <circle cx="80" cy="54" r="8" fill={primarySoft} stroke={primary} strokeWidth="1.6" />
                <path d="M77 54H83M80 51V57" stroke={primary} strokeWidth="1.8" strokeLinecap="round" />
            </svg>
        );
    }

    if (kind === 'providers') {
        return (
            <svg {...common}>
                <ellipse cx="56" cy="73" rx="36" ry="5" fill={neutralFloor} />
                <circle cx="56" cy="14" r="2.2" fill={primaryLight} />
                <path d="M22 17L24 19L22 21L20 19L22 17Z" fill={neutralBorder} />
                <rect x="16" y="21" width="32" height="42" rx="8" fill={neutralSurface} stroke={neutralBorder} strokeWidth="1.6" />
                <circle cx="32" cy="34" r="4.5" fill={neutralFill} stroke={neutralStroke} strokeWidth="1.5" />
                <path d="M24 46H40" stroke={neutralStroke} strokeWidth="2" strokeLinecap="round" />
                <path d="M27 53H37" stroke={neutralBorder} strokeWidth="2" strokeLinecap="round" />
                <path d="M48 42H64" stroke={primary} strokeWidth="1.8" strokeDasharray="3.5 3.5" strokeLinecap="round" />
                <circle cx="56" cy="42" r="3.5" fill="#FFFFFF" stroke={primary} strokeWidth="1.8" />
                <rect x="64" y="21" width="32" height="42" rx="8" fill="#FFFFFF" stroke={primary} strokeWidth="1.8" />
                <circle cx="80" cy="34" r="4.5" fill={primarySoft} stroke={primary} strokeWidth="1.6" />
                <path d="M72 46H88" stroke={primary} strokeWidth="2" strokeLinecap="round" />
                <path d="M75 53H85" stroke={primaryMid} strokeWidth="2" strokeLinecap="round" />
            </svg>
        );
    }

    if (kind === 'tools') {
        return (
            <svg {...common}>
                <ellipse cx="56" cy="73" rx="34" ry="5" fill={neutralFloor} />
                <circle cx="19" cy="24" r="2.2" fill={neutralBorder} />
                <circle cx="93" cy="54" r="2.4" fill={primaryLight} />
                <rect x="24" y="14" width="28" height="24" rx="7" fill={neutralSurface} stroke={neutralBorder} strokeWidth="1.6" />
                <path d="M32 26H44" stroke={neutralStroke} strokeWidth="2" strokeLinecap="round" />
                <rect x="60" y="14" width="28" height="24" rx="7" fill="#FFFFFF" stroke={primary} strokeWidth="1.8" />
                <path d="M74 21V31M69 26H79" stroke={primary} strokeWidth="2" strokeLinecap="round" />
                <rect x="24" y="44" width="28" height="24" rx="7" fill="#FFFFFF" stroke={primary} strokeWidth="1.8" />
                <circle cx="38" cy="56" r="4.5" fill={primarySoft} stroke={primary} strokeWidth="1.6" />
                <rect x="60" y="44" width="28" height="24" rx="7" fill={neutralSurface} stroke={neutralBorder} strokeWidth="1.6" />
                <path d="M68 56H80" stroke={neutralStroke} strokeWidth="2" strokeLinecap="round" />
            </svg>
        );
    }

    if (kind === 'shield') {
        return (
            <svg {...common}>
                <ellipse cx="56" cy="74" rx="30" ry="4.8" fill={neutralFloor} />
                <circle cx="56" cy="40" r="27" fill={primaryWash} />
                <circle cx="56" cy="40" r="21" fill={primarySoft} />
                <circle cx="23" cy="26" r="2.4" fill={primaryLight} />
                <circle cx="90" cy="29" r="2" fill={neutralBorder} />
                <path d="M88 53L90.5 55.5L88 58L85.5 55.5L88 53Z" fill={primaryMid} />
                <path d="M56 14L77 22.2V38.6C77 51.2 68.1 61.2 56 65.2C43.9 61.2 35 51.2 35 38.6V22.2L56 14Z" fill="#FFFFFF" stroke={primary} strokeWidth="1.9" strokeLinejoin="round" />
                <path d="M56 20.5L71 26.4V38.4C71 47.7 64.5 55.2 56 58.3C47.5 55.2 41 47.7 41 38.4V26.4L56 20.5Z" fill={primaryWash} />
                <path d="M47.5 39.2L53.4 45.1L65.2 33.3" stroke={primary} strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" />
            </svg>
        );
    }

    if (kind === 'archive') {
        return (
            <svg {...common}>
                <ellipse cx="56" cy="73" rx="34" ry="5" fill={neutralFloor} />
                <circle cx="20" cy="23" r="2.2" fill={primaryLight} />
                <circle cx="92" cy="21" r="2.2" fill={neutralBorder} />
                <rect x="22" y="18" width="68" height="46" rx="9" fill={neutralSurface} stroke={neutralBorder} strokeWidth="1.6" />
                <path d="M35 29H77" stroke={neutralStroke} strokeWidth="2" strokeLinecap="round" />
                <path d="M42 36H70" stroke={neutralBorder} strokeWidth="2" strokeLinecap="round" />
                <path d="M22 44H42L46.5 51H65.5L70 44H90V55C90 59.971 85.971 64 81 64H31C26.029 64 22 59.971 22 55V44Z" fill="#FFFFFF" stroke={primary} strokeWidth="1.8" strokeLinejoin="round" />
                <path d="M48 56H64" stroke={primaryMid} strokeWidth="2" strokeLinecap="round" />
            </svg>
        );
    }

    return (
        <svg {...common}>
            <ellipse cx="56" cy="73" rx="32" ry="5" fill={neutralFloor} />
            <circle cx="22" cy="22" r="2.2" fill={neutralBorder} />
            <circle cx="90" cy="25" r="2.5" fill={primaryLight} />
            <rect x="25" y="14" width="56" height="50" rx="9" fill={neutralSurface} stroke={neutralBorder} strokeWidth="1.6" />
            <rect x="33" y="22" width="46" height="38" rx="7" fill="#FFFFFF" stroke={primary} strokeWidth="1.8" />
            <path d="M43 34H69" stroke={primary} strokeWidth="2" strokeLinecap="round" />
            <path d="M43 43H63" stroke={neutralStroke} strokeWidth="2" strokeLinecap="round" />
            <path d="M43 51H55" stroke={neutralBorder} strokeWidth="2" strokeLinecap="round" />
        </svg>
    );
}

export function SettingsEmptyState({
    illustration = 'default',
    title,
    description = '',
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
            {description ? <p className="oyiso-empty-state-desc">{description}</p> : null}
        </div>
    );
}
