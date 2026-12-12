/**
 * Category illustrations shown on product cards.
 *
 * Every product in a category shares one brand-neutral line-art image, generated
 * once and stored in public/categories/ (a .webp for the site, a .png twin for PDFs).
 * They represent the CATEGORY, not the individual product, which is why they are
 * deliberately schematic and carry no brand marks or model-specific detail.
 *
 * Ids here must match both the database category ids and the WebP filenames.
 */
const CATEGORY_IMAGE_IDS = new Set([
  'cabinet',
  'cabinet-fan',
  'cpu-cooler',
  'external-drive',
  'fan-controller',
  'graphics-card',
  'hdd-internal',
  'keyboard',
  'laptop-battery',
  'laptop-charger',
  'laptop-keyboard',
  'laptop-screen',
  'monitor',
  'motherboard',
  'power-supply',
  'processor',
  'ram-desktop',
  'ram-laptop',
  'ssd-nvme',
  'ssd-sata',
  'usb-mouse',
  'webcam',
]);

/**
 * Path to the bundled image for a category, or null when none exists (a newly
 * added category renders without an image rather than a broken one).
 */
export function getCategoryImage(categoryId: string | undefined): string | null {
  if (!categoryId || !CATEGORY_IMAGE_IDS.has(categoryId)) return null;
  return `/categories/${categoryId}.webp`;
}

export interface ResolvedCategoryImage {
  url: string;
  /** Pasted links are on unknown hosts, so they bypass the Next image optimizer. */
  unoptimized: boolean;
  alt: string;
}

/**
 * Picks the image to show for a category: one the admin set in the admin panel
 * if there is one, otherwise the illustration bundled in public/categories/.
 */
export function resolveCategoryImage(
  category: { id?: string; image?: { url?: string; source?: string; alt?: string } } | undefined,
  categoryId?: string
): ResolvedCategoryImage | null {
  const uploaded = category?.image?.url?.trim();
  if (uploaded) {
    return {
      url: uploaded,
      unoptimized: category?.image?.source === 'link',
      alt: category?.image?.alt?.trim() || '',
    };
  }
  const fallback = getCategoryImage(categoryId ?? category?.id);
  return fallback ? { url: fallback, unoptimized: false, alt: '' } : null;
}

export { CATEGORY_IMAGE_IDS };
