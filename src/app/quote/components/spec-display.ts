/**
 * Presentation helpers for raw product spec values. Kept out of ProductCard.tsx so
 * they can be unit tested without a JSX transform.
 */

/** How many spec rows a card shows before it starts crowding the price and button. */
export const MAX_CARD_SPECS = 3;

/**
 * Turns a raw spec value into something a customer can read. Booleans were going
 * through String() and printing a bare "false", which tells a shopper nothing;
 * arrays came out comma-jammed as "ATX,mATX,Mini-ITX".
 */
export function formatSpecValue(value: string | number | boolean | string[]): string {
  if (typeof value === 'boolean') return value ? 'Yes' : 'No';
  if (Array.isArray(value)) return value.join(' · ');
  return String(value);
}

/** "caseSupportedFormFactors" → "Case Supported Form Factors" */
export function formatSpecLabel(key: string): string {
  const spaced = key.replace(/([A-Z])/g, ' $1').replace(/[_-]+/g, ' ').trim();
  return spaced.charAt(0).toUpperCase() + spaced.slice(1);
}

/** Drops blank and empty-array specs, then formats what is left for display. */
export function buildDisplaySpecs(
  specs: Record<string, string | number | boolean | string[]>,
  limit: number = MAX_CARD_SPECS
) {
  return Object.entries(specs)
    .filter(([, value]) =>
      Array.isArray(value) ? value.length > 0 : value !== '' && value !== null && value !== undefined
    )
    .slice(0, limit)
    .map(([key, value]) => ({
      key,
      label: formatSpecLabel(key),
      value: formatSpecValue(value),
    }));
}
