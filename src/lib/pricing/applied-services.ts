import type { ServiceItem } from '@/lib/db/types';

/** Parts that must be in the quote for it to be a PC that needs putting together. */
const ASSEMBLED_PC_CATEGORY_IDS = ['processor', 'motherboard'];

/**
 * Services that apply to an assembled PC unless the shop says otherwise.
 *
 * Used only as the fallback: if any active service carries `autoAddToBuilds`,
 * the shop has stated its policy in the database and that wins.
 */
export const DEFAULT_APPLIED_SERVICE_IDS = ['srv-assembly', 'srv-os-install'];

/**
 * The services to include in a quotation's final price (admin reference only).
 *
 * They apply when the quote holds a processor and a motherboard, i.e. a PC to
 * assemble. Single products such as a mouse or a keyboard get none.
 */
export function resolveAppliedServices(
  services: ServiceItem[],
  categoryIds: string[]
): ServiceItem[] {
  if (!ASSEMBLED_PC_CATEGORY_IDS.every((id) => categoryIds.includes(id))) return [];
  const active = services.filter((service) => service.isActive);
  const flagged = active.filter((service) => service.autoAddToBuilds);
  if (flagged.length > 0) return flagged;
  return active.filter((service) => DEFAULT_APPLIED_SERVICE_IDS.includes(service.id));
}
