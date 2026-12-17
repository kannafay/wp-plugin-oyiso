/**
 * Custom Oyiso ("橘子猫头") abstract geometric cat-ear swirl "O" brand mark.
 * Two interlocking smooth cubic-Bezier ribbons fusing feline ears with a fluid "O" ring.
 */
export const OYISO_BRAND_PATH =
    'M14.25 9.26C15 9.92 15.72 10.51 16.12 11.47C16.31 11.92 16.4 12.43 16.41 12.91C16.49 15.7 14.02 17.56 11.44 17.89C9.23 18.17 6.8 17.52 5.14 15.98C4.82 15.69 4.54 15.37 4.27 15.04C4.02 14.76 3.74 14.37 3.53 14.17C3.66 15.28 4.02 16.4 4.59 17.37C7 21.48 12.6 22.86 16.61 20.26C18.25 19.19 19.95 17.32 20.19 15.3C20.57 11.96 17.18 9.6 14.25 9.26Z'
    + ' M9.73 16.89C9.12 16.45 8.56 15.94 8.17 15.28C7.22 13.65 7.43 11.56 8.69 10.15C9.36 9.39 10.33 8.88 11.29 8.58C13.79 7.8 16.72 8.35 18.72 10.06C19.43 10.66 19.92 11.43 20.49 12.14C20.49 9.99 20.55 7.85 20.49 5.7C20.47 5.14 20.53 4.57 20.49 4.01C20.42 3.12 19.68 2.4 18.78 2.4C18.14 2.4 17.64 2.83 17.17 3.2C16.38 3.81 15.62 4.48 14.8 5.03C12.88 4.48 11.14 4.47 9.21 5.02C8.35 4.51 7.54 3.79 6.75 3.15C6.26 2.77 5.77 2.35 5.11 2.4C3.12 2.55 3.51 4.89 3.51 6.25C3.51 6.64 3.49 7.03 3.49 7.41C3.49 8.77 3.34 10.29 3.65 11.62C4.27 14.3 6.85 16.98 9.73 16.89Z';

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
