import type { ServiceItem } from '@/lib/db/types';

/**
 * Services charged on every quotation unless the shop says otherwise.
 *
 * Used only as the fallback: if any active service carries `autoAddToBuilds`,
 * the shop has stated its policy in the database and that wins. This list
 * exists so the behaviour is correct before anyone sets that flag.
 */
export const DEFAULT_APPLIED_SERVICE_IDS = ['srv-assembly', 'srv-os-install'];

/**
 * The service charges that apply to a quotation.
 *
 * Deliberately not a customer choice: the same rule runs in the builder (to
 * show the note) and in the quote API (to price the document), so what the
 * customer is told and what they are billed cannot drift apart.
 */
export function resolveAppliedServices(services: ServiceItem[]): ServiceItem[] {
  const active = services.filter((service) => service.isActive);
  const flagged = active.filter((service) => service.autoAddToBuilds);
  if (flagged.length > 0) return flagged;
  return active.filter((service) => DEFAULT_APPLIED_SERVICE_IDS.includes(service.id));
}
