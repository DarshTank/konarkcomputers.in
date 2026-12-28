import type { Product } from '../db/types';
import { socketVendor } from '../catalog/cpu-platforms';

export type BuildPlatform = 'intel' | 'ryzen';

/** Categories whose products carry a platform (they decide Intel vs Ryzen). */
const PLATFORM_CATEGORIES = new Set(['processor', 'motherboard']);

/**
 * Works out Intel vs Ryzen from the socket, then the brand. Products added in
 * the admin panel have no `platform`, and without one a new CPU was never tried.
 */
export function inferBuildPlatform(
  product: Pick<Product, 'categoryId' | 'brandId' | 'specs'>
): BuildPlatform | undefined {
  if (!PLATFORM_CATEGORIES.has(product.categoryId)) return undefined;
  const socketName = String(product.specs?.socket ?? '').trim();
  const vendor = socketVendor(socketName);
  if (vendor) return vendor === 'intel' ? 'intel' : 'ryzen';
  const socket = socketName.toUpperCase();
  if (/^LGA/.test(socket)) return 'intel';
  if (/^AM\d/.test(socket)) return 'ryzen';
  if (product.categoryId === 'processor') {
    const brand = String(product.brandId ?? '').toLowerCase();
    if (brand === 'intel') return 'intel';
    if (brand === 'amd') return 'ryzen';
  }
  return undefined;
}

export function buildPlatformOf(
  product: Pick<Product, 'categoryId' | 'brandId' | 'specs' | 'platform'>
): BuildPlatform | undefined {
  return product.platform ?? inferBuildPlatform(product);
}

/**
 * Every sellable product may be used in a suggested build unless the shop
 * turned it off (`buildEligibleOverride: false`). The stored `buildEligible`
 * is not trusted on its own: the product schema defaults it to false, so every
 * product created in the admin panel was silently left out of suggestions.
 */
export function isBuildEligible(product: Pick<Product, 'buildEligibleOverride'>): boolean {
  return product.buildEligibleOverride !== false;
}

/** Keeps the stored build fields in step with the rules above on every admin save. */
export function withBuildFields<T extends Partial<Product>>(product: T): T {
  const next: T = { ...product, buildEligible: product.buildEligibleOverride !== false };
  if (next.categoryId) {
    // The socket wins over a stored value, so editing a CPU's socket moves it to the right platform.
    const platform = inferBuildPlatform({
      categoryId: next.categoryId,
      brandId: next.brandId ?? '',
      specs: next.specs ?? {},
    });
    if (platform) next.platform = platform;
  }
  return next;
}
