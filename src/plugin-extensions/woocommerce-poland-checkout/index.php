<?php

declare(strict_types=1);

defined('ABSPATH') || exit;

/**
 * Backward-compatibility shim for legacy callers referencing Oyiso_WC_Poland_Checkout.
 *
 * Address splitting, postcode validation, and international phone validation are now
 * universal core-field capabilities handled by Oyiso_WC_Checkout_Form.
 */
if (!class_exists('Oyiso_WC_Poland_Checkout')) {
    final class Oyiso_WC_Poland_Checkout
    {
        public const STREET = 'oyiso-checkout/street';
        public const HOUSE = 'oyiso-checkout/house-number';

        public static function enabled(): bool
        {
            return class_exists('Oyiso_WC_Checkout_Form') && Oyiso_WC_Checkout_Form::isAddressSplitForCountry('PL');
        }

        /** @return array{street: string, house: string} */
        public static function addressParts(WC_Data $object, string $group): array
        {
            return class_exists('Oyiso_WC_Checkout_Form')
                ? Oyiso_WC_Checkout_Form::addressParts($object, $group)
                : ['street' => '', 'house' => ''];
        }

        public static function joinAddress(string $street, string $house): string
        {
            return class_exists('Oyiso_WC_Checkout_Form')
                ? Oyiso_WC_Checkout_Form::joinAddress($street, $house)
                : trim($street . ' ' . $house);
        }

        public static function validateHouse(string $value): WP_Error|bool
        {
            return class_exists('Oyiso_WC_Checkout_Form')
                ? Oyiso_WC_Checkout_Form::validateHouseNumber($value)
                : true;
        }

        public static function postcode(string $value): string
        {
            return class_exists('Oyiso_WC_Checkout_Form')
                ? Oyiso_WC_Checkout_Form::normalizePostcode($value, 'PL')
                : trim($value);
        }

        public static function phone(string $value): string
        {
            return class_exists('Oyiso_WC_Checkout_Form')
                ? Oyiso_WC_Checkout_Form::normalizePhone($value, 'PL')
                : trim($value);
        }

        public static function validPhone(string $value): bool
        {
            return class_exists('Oyiso_WC_Checkout_Form')
                ? Oyiso_WC_Checkout_Form::isValidPhone($value, 'PL')
                : false;
        }

        /** @param mixed $value */
        public static function text($value): string
        {
            return is_scalar($value) ? trim(sanitize_text_field((string) $value)) : '';
        }
    }
}
