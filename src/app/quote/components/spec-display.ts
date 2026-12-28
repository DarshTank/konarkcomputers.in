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

/** Units written at the end of a spec key: "coreClockMhz" is a number of MHz. */
const KEY_UNITS: Record<string, string> = {
  Ghz: 'GHz', Mhz: 'MHz', Hz: 'Hz', Gb: 'GB', Mm: 'mm', Ms: 'ms', W: 'W', In: 'in', Dpi: 'DPI',
};
const ACRONYMS: Record<string, string> = {
  cpu: 'CPU', gpu: 'GPU', psu: 'PSU', pwm: 'PWM', rpm: 'RPM', tdp: 'TDP', usb: 'USB', vram: 'VRAM',
};

/**
 * Every spec of a product for its details card. Specs the shop has defined come
 * first, under the shop's own label and unit; the rest are named from their key.
 */
export function buildFullSpecs(
  specs: Record<string, string | number | boolean | string[]>,
  definitions: { key: string; label: string; unit?: string | null }[]
) {
  const rows = buildDisplaySpecs(specs, Infinity).map(({ key, value }) => {
    const order = definitions.findIndex((definition) => definition.key === key);
    const definition = definitions[order];
    const suffix = definition ? undefined : key.match(/[a-z](Ghz|Mhz|Hz|Gb|Mm|Ms|W|In|Dpi)$/)?.[1];
    const unit = definition ? definition.unit : suffix && KEY_UNITS[suffix];
    const label = definition
      ? definition.label
      : formatSpecLabel(suffix ? key.slice(0, -suffix.length) : key)
          .split(' ')
          .map((word, index) => ACRONYMS[word.toLowerCase()] ?? (index ? word.toLowerCase() : word))
          .join(' ');
    return {
      key,
      label,
      value: unit && !value.toLowerCase().endsWith(unit.toLowerCase()) ? `${value} ${unit}` : value,
      order: definition ? order : definitions.length,
    };
  });
  // "cpuGeneration" is the older form of "generation": show it only on its own.
  return rows
    .filter((row) => row.key !== 'cpuGeneration' || !rows.some((other) => other.key === 'generation'))
    .sort((a, b) => a.order - b.order);
}
