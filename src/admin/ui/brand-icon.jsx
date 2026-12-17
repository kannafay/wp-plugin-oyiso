/**
 * Custom Oyiso ("橘子猫头") monochrome geometric feline emblem.
 * Matches the solid + sharp negative-space cutout aesthetic of the WP admin sidebar icons.
 */
export const OYISO_BRAND_PATH =
    'M12 7.3L15.1 6.1L19.6 2.8Q20.6 2.1 20.8 3.3L21.3 10.6C21.4 12.8 20.6 14.9 19 16.5L14.3 20.5C13 21.5 11 21.5 9.7 20.5L5 16.5C3.4 14.9 2.6 12.8 2.7 10.6L3.2 3.3Q3.4 2.1 4.4 2.8L8.9 6.1Z'
    + ' M5.8 11.1L10.3 12.4L9.5 14.3L6.3 13.4Z'
    + ' M18.2 11.1L13.7 12.4L14.5 14.3L17.7 13.4Z'
    + ' M10.4 15.9L13.6 15.9L12 17.8Z';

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
