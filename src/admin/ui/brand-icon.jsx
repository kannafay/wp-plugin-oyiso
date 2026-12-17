/**
 * Custom Oyiso ("橘子猫头") smooth monochrome cat-head emblem.
 * Soft continuous Bezier silhouette with clean rounded capsule eyes and subtle nose cutout,
 * matching the flat monochrome visual weight of the WordPress admin sidebar icons.
 */
export const OYISO_BRAND_PATH =
    'M12 5.6C13.6 5.6 14.9 5.9 15.9 6.3C17.3 4.7 18.7 3.4 19.6 3.7C20.5 4 20.8 5.8 20.7 8.4C21.2 9.8 21.4 11.4 21.2 13.1C20.8 16.9 17.2 20.6 12 20.6C6.8 20.6 3.2 16.9 2.8 13.1C2.6 11.4 2.8 9.8 3.3 8.4C3.2 5.8 3.5 4 4.4 3.7C5.3 3.4 6.7 4.7 8.1 6.3C9.1 5.9 10.4 5.6 12 5.6Z'
    + ' M8.7 11.3A1.15 1.15 0 0 1 9.85 12.45V13.45A1.15 1.15 0 0 1 8.7 14.6A1.15 1.15 0 0 1 7.55 13.45V12.45A1.15 1.15 0 0 1 8.7 11.3Z'
    + ' M15.3 11.3A1.15 1.15 0 0 1 16.45 12.45V13.45A1.15 1.15 0 0 1 15.3 14.6A1.15 1.15 0 0 1 14.15 13.45V12.45A1.15 1.15 0 0 1 15.3 11.3Z'
    + ' M11.1 15.5H12.9C13.35 15.5 13.55 16.02 13.22 16.32L12.32 17.02C12.13 17.17 11.87 17.17 11.68 17.02L10.78 16.32C10.45 16.02 10.65 15.5 11.1 15.5Z';

export function OyisoBrandIcon({ size = 20, className = '', ...props }) {
    return (
        <svg
            width={size}
            height={size}
            viewBox="1.5 1.5 21 21"
            fill="currentColor"
            className={className || undefined}
            aria-hidden="true"
            {...props}
        >
            <path fillRule="evenodd" clipRule="evenodd" d={OYISO_BRAND_PATH} />
        </svg>
    );
}
