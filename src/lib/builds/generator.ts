import type {
  BuildConfig,
  BuildProfile,
  Category,
  CompatibilityRule,
  Product,
  QuoteItemSnapshot,
  ServiceItem,
} from '../db/types';
import { calculateTotals, type CalculatedTotals, type LineItem } from '../pricing/calculator';
import { resolveAppliedServices } from '../pricing/applied-services';
import { evaluateProductCompatibility, validateCartConflicts } from '../compat/engine';
import type { ProductForCompat } from '../compat/types';
import { buildPlatformOf, isBuildEligible } from './eligibility';

export interface CatalogSnapshot {
  products: Product[];
  categories: Category[];
  attributes: { key: string; categoryId: string; compatKey: boolean; label: string; type: string }[];
  rules: CompatibilityRule[];
  services: ServiceItem[];
  profiles: BuildProfile[];
  taxSettings: { shopStateCode: number; roundOff: boolean };
}

export interface BuildRequest {
  platform: 'intel' | 'ryzen';
  budgetPaise: number;
  customerStateCode?: number;
}

export interface GeneratedBuild {
  id: string;
  profileId: string;
  items: { productId: string; categoryId: string; qty: number }[];
  /** Parts only, the figure the quote cart shows once this build is picked. */
  totals: CalculatedTotals;
  /** Parts + service charges: the grand total the quotation will show. */
  totalsWithServices: CalculatedTotals;
  /** Service charges the quotation will add on top of `totals`. */
  serviceLines: QuoteItemSnapshot[];
  budgetUsePct: number;
  isStretch: boolean;
  warnings: string[];
  score: number;
}

export interface GenerateBuildsResult {
  builds: GeneratedBuild[];
  reason?: 'NO_PARTS' | 'BUDGET_TOO_LOW' | 'NO_COMPATIBLE_SET';
  /** Part slots that had no sellable, compatible product for any processor tried. */
  missingCategories?: string[];
}

/** Alternatives accepted when a profile's required category has no usable product. */
const SLOT_ALTERNATIVES: Record<string, string[]> = {
  'ssd-nvme': ['ssd-nvme', 'ssd-sata'],
};

/** Minimum PSU wattage for a build without a dedicated graphics card. */
const MIN_PSU_WATTS_WITHOUT_GPU = 400;
const MAX_CPUS_TRIED = 16;
const MAX_REPAIR_STEPS = 60;

function isSellable(product: Product): boolean {
  return product.isActive &&
    product.isPublished === true &&
    (product.pricing.priceSet ?? true) &&
    product.pricing.pricePaise > 0 &&
    (product.stock.status === 'in_stock' || product.stock.status === 'low');
}

function asCompat(product: Product): ProductForCompat {
  return {
    id: product.id,
    name: product.name,
    categoryId: product.categoryId,
    brandId: product.brandId,
    brandName: product.brandName || product.brandId,
    specs: product.specs,
    compat: product.compat,
    condition: product.condition,
  };
}

function snapshotService(service: ServiceItem): QuoteItemSnapshot {
  return {
    productId: `service:${service.id}`,
    sku: service.id,
    name: service.name,
    categoryName: 'Service',
    brandName: '',
    specsSummary: '',
    condition: 'new',
    warrantyMonths: 0,
    qty: 1,
    unitPricePaise: service.pricePaise,
    priceIncludesGst: service.priceIncludesGst,
    gstRateBps: service.gstRateBps,
    hsnCode: service.sacCode,
    taxablePaise: 0,
    cgstPaise: 0,
    sgstPaise: 0,
    igstPaise: 0,
    lineTotalPaise: 0,
  };
}

function chooseProfile(request: BuildRequest, profiles: BuildProfile[]): BuildProfile | undefined {
  return profiles
    .filter((profile) => profile.isActive &&
      request.budgetPaise >= profile.minBudgetPaise &&
      request.budgetPaise <= profile.maxBudgetPaise)
    .sort((a, b) => a.tier - b.tier || a.id.localeCompare(b.id))[0];
}

function specNumber(product: Product, key: string): number | undefined {
  const value = product.specs[key];
  const n = typeof value === 'number' ? value : Number(value);
  return Number.isFinite(n) ? n : undefined;
}

function hasIntegratedGraphics(cpu: Product): boolean {
  if (typeof cpu.specs.integratedGraphics === 'boolean') return cpu.specs.integratedGraphics;
  return Boolean(cpu.specs.graphics);
}

function meetsMinSpecs(product: Product, minSpecs: Record<string, number | string> | undefined): boolean {
  if (!minSpecs) return true;
  return Object.entries(minSpecs).every(([key, min]) => {
    if (typeof min === 'number') {
      const value = specNumber(product, key);
      return value !== undefined && value >= min;
    }
    return String(product.specs[key] ?? '').toLowerCase() === String(min).toLowerCase();
  });
}

interface Slot {
  /** Category id used for profile shares/minSpecs. */
  key: string;
  categories: string[];
}

export function generateBuilds(
  request: BuildRequest,
  catalog: CatalogSnapshot,
  config: BuildConfig
): GenerateBuildsResult {
  if (!Number.isSafeInteger(request.budgetPaise) || request.budgetPaise <= 0) {
    return { builds: [], reason: 'BUDGET_TOO_LOW' };
  }

  const profile = chooseProfile(request, catalog.profiles);
  if (!profile) return { builds: [], reason: 'BUDGET_TOO_LOW' };

  // Read straight from the live catalog on every request, so a product published
  // in the admin panel competes for its slot on the very next suggestion.
  const products = catalog.products
    .filter((product) => isSellable(product) && isBuildEligible(product))
    .filter((product) => {
      const platform = buildPlatformOf(product);
      return !platform || platform === request.platform;
    });
  if (products.length === 0) return { builds: [], reason: 'NO_PARTS' };

  const shopStateCode = catalog.taxSettings.shopStateCode;
  const customerStateCode = request.customerStateCode ?? shopStateCode;
  // The services the quotation will bill, from the same rule the quote API uses.
  // They are reported alongside each build but kept out of its price: the budget,
  // the card price, the quote sidebar and the server's budget verdict are all
  // parts-only, so a suggested PC must show the same figure the cart will show.
  // (Pricing it with only some services made the card disagree with both the
  // cart and the final quotation.)
  const serviceItems = resolveAppliedServices(catalog.services);
  const serviceLineItems = serviceItems.map((service): LineItem => ({
    productId: service.id,
    qty: 1,
    unitPricePaise: service.pricePaise,
    priceIncludesGst: service.priceIncludesGst,
    gstRateBps: service.gstRateBps,
    hsnCode: service.sacCode,
  }));

  const byCategory = new Map<string, Product[]>();
  for (const product of products) {
    const list = byCategory.get(product.categoryId) || [];
    list.push(product);
    byCategory.set(product.categoryId, list);
  }
  for (const list of byCategory.values()) {
    list.sort((a, b) => a.pricing.pricePaise - b.pricing.pricePaise || a.id.localeCompare(b.id));
  }

  const compatOf = new Map(products.map((product) => [product.id, asCompat(product)]));
  const isCompatible = (candidate: Product, others: Product[]): boolean =>
    others.length === 0 ||
    evaluateProductCompatibility({
      cart: others.map((other) => ({ product: compatOf.get(other.id)!, qty: 1 })),
      candidate: compatOf.get(candidate.id)!,
      categories: catalog.categories,
      attributes: catalog.attributes,
      rules: catalog.rules,
      strict: true,
    }).status !== 'incompatible';

  /** Parts only, or parts + services in one pass (as the quote API costs a quotation). */
  const totalsFor = (parts: Product[], withServices = false) => calculateTotals(
    [
      ...parts.map((product): LineItem => ({
        productId: product.id,
        qty: 1,
        unitPricePaise: product.pricing.pricePaise,
        priceIncludesGst: product.pricing.priceIncludesGst,
        gstRateBps: product.pricing.gstRateBps,
        hsnCode: product.pricing.hsnCode,
      })),
      ...(withServices ? serviceLineItems : []),
    ],
    { shopStateCode, customerStateCode, roundOff: catalog.taxSettings.roundOff }
  );

  const upper = Math.round(request.budgetPaise * (1 + config.stretchPct / 100));
  const lower = Math.round(request.budgetPaise * (1 - config.tolerancePct / 100));
  const shareTarget = (key: string) => Math.max(0, Math.round(request.budgetPaise * (profile.shares[key] ?? 0)));

  const cpuTarget = shareTarget('processor');
  const cpuCandidates = (byCategory.get('processor') || [])
    .filter((product) => buildPlatformOf(product) === request.platform)
    .filter((product) => product.pricing.pricePaise < request.budgetPaise)
    .sort((a, b) =>
      Math.abs(a.pricing.pricePaise - cpuTarget) - Math.abs(b.pricing.pricePaise - cpuTarget) ||
      a.id.localeCompare(b.id)
    )
    .slice(0, MAX_CPUS_TRIED);
  if (cpuCandidates.length === 0) return { builds: [], reason: 'NO_PARTS', missingCategories: ['processor'] };

  const missing = new Set<string>();
  const builds: GeneratedBuild[] = [];

  for (const cpu of cpuCandidates) {
    const slots: Slot[] = profile.required
      .filter((categoryId) => categoryId !== 'processor')
      .map((categoryId) => ({ key: categoryId, categories: SLOT_ALTERNATIVES[categoryId] ?? [categoryId] }));
    const needsGpu = config.requireGpuWhenNoIgpu && !hasIntegratedGraphics(cpu);
    if (needsGpu && !slots.some((slot) => slot.key === 'graphics-card')) {
      slots.push({ key: 'graphics-card', categories: ['graphics-card'] });
    }
    if (cpu.specs.coolerIncluded === false && !slots.some((slot) => slot.key === 'cpu-cooler')) {
      slots.push({ key: 'cpu-cooler', categories: ['cpu-cooler'] });
    }
    // The PSU check needs the graphics card, and the cabinet check the motherboard: order matters.
    const order = ['motherboard', 'ram-desktop', 'graphics-card', 'ssd-nvme', 'power-supply', 'cabinet', 'cpu-cooler'];
    slots.sort((a, b) => (order.indexOf(a.key) + 1 || 99) - (order.indexOf(b.key) + 1 || 99));

    /** Every product that may fill a slot, ignoring compatibility (that is checked against the build). */
    const pool = (slot: Slot, chosen: Map<string, Product>): Product[] =>
      slot.categories
        .flatMap((categoryId) => byCategory.get(categoryId) || [])
        .filter((product) => meetsMinSpecs(product, profile.minSpecs[slot.key]))
        .filter((product) => {
          if (slot.key === 'cabinet') return product.specs.psuIncluded !== true;
          if (slot.key === 'cpu-cooler') {
            // When both ratings are known, the cooler must handle the CPU's TDP.
            const rating = specNumber(product, 'tdpRatingW');
            const tdp = specNumber(cpu, 'tdpW');
            return rating === undefined || tdp === undefined || rating >= tdp;
          }
          if (slot.key === 'power-supply') {
            const gpu = chosen.get('graphics-card');
            const needed = gpu ? specNumber(gpu, 'recommendedPsuW') ?? 0 : MIN_PSU_WATTS_WITHOUT_GPU;
            return (specNumber(product, 'wattage') ?? 0) >= needed;
          }
          return true;
        })
        .sort((a, b) => a.pricing.pricePaise - b.pricing.pricePaise || a.id.localeCompare(b.id));

    // 1. Pick each slot near its budget share, compatible with everything chosen so far.
    const chosen = new Map<string, Product>([['processor', cpu]]);
    let complete = true;
    for (const slot of slots) {
      const target = shareTarget(slot.key);
      const others = [...chosen.values()];
      const pick = pool(slot, chosen)
        .filter((product) => isCompatible(product, others))
        .sort((a, b) =>
          Math.abs(a.pricing.pricePaise - target) - Math.abs(b.pricing.pricePaise - target) ||
          a.id.localeCompare(b.id)
        )[0];
      if (!pick) {
        missing.add(slot.key);
        complete = false;
        break;
      }
      chosen.set(slot.key, pick);
    }
    if (!complete) continue;

    // 2. Repair: move parts down (over budget) or up (well under budget) one step at a time.
    const alternatives = (slotKey: string): Product[] => {
      const slot = slots.find((s) => s.key === slotKey)!;
      const others = [...chosen.entries()].filter(([key]) => key !== slotKey).map(([, product]) => product);
      return pool(slot, chosen).filter((product) => isCompatible(product, others));
    };
    for (let step = 0; step < MAX_REPAIR_STEPS; step++) {
      const total = totalsFor([...chosen.values()]).grandTotalPaise;
      if (total >= lower && total <= upper) break;
      const overBudget = total > upper;
      let best: { slotKey: string; product: Product; gain: number } | undefined;
      for (const slot of slots) {
        const current = chosen.get(slot.key)!;
        const options = alternatives(slot.key);
        const index = options.findIndex((product) => product.id === current.id);
        const next = overBudget
          ? options.slice(0, Math.max(0, index)).reverse().find((p) => p.pricing.pricePaise < current.pricing.pricePaise)
          : options.slice(index + 1).find((p) => p.pricing.pricePaise > current.pricing.pricePaise &&
            total + (p.pricing.pricePaise - current.pricing.pricePaise) <= upper);
        if (!next) continue;
        // Over budget: drop the part furthest above its share. Under: raise the one furthest below.
        const gain = overBudget
          ? current.pricing.pricePaise - shareTarget(slot.key)
          : shareTarget(slot.key) - current.pricing.pricePaise;
        if (!best || gain > best.gain) best = { slotKey: slot.key, product: next, gain };
      }
      if (!best) break;
      chosen.set(best.slotKey, best.product);
      // A GPU change can change the PSU requirement; re-pick the PSU if it no longer qualifies.
      if (best.slotKey === 'graphics-card' && chosen.has('power-supply')) {
        const psuSlot = slots.find((slot) => slot.key === 'power-supply')!;
        const psuOk = pool(psuSlot, chosen).some((p) => p.id === chosen.get('power-supply')!.id);
        if (!psuOk) {
          const replacement = alternatives('power-supply')[0];
          if (!replacement) break;
          chosen.set('power-supply', replacement);
        }
      }
    }

    const selected = [...chosen.values()];
    const validation = validateCartConflicts(
      selected.map((product) => ({ product: compatOf.get(product.id)!, qty: 1 })),
      catalog.categories,
      catalog.attributes,
      catalog.rules,
      { strict: true }
    );
    if (validation.hasConflicts) continue;

    const totals = totalsFor(selected);
    if (totals.grandTotalPaise < lower || totals.grandTotalPaise > upper) continue;

    const isStretch = totals.grandTotalPaise > request.budgetPaise;
    // Balance: how far each part is from its share of the budget (0 = exactly on plan).
    // Without it, a cheap CPU plus oversized RAM/SSD/case would rank as high as a balanced build.
    const imbalance = [...chosen.entries()].reduce(
      (sum, [key, product]) => sum + Math.abs(product.pricing.pricePaise - shareTarget(key)),
      0
    ) / request.budgetPaise;
    const budgetUse = totals.grandTotalPaise / request.budgetPaise;
    builds.push({
      id: `${profile.id}:${selected.map((product) => product.id).join(',')}`,
      profileId: profile.id,
      items: selected.map((product) => ({ productId: product.id, categoryId: product.categoryId, qty: 1 })),
      totals,
      totalsWithServices: totalsFor(selected, true),
      serviceLines: serviceItems.map(snapshotService),
      budgetUsePct: (totals.grandTotalPaise / request.budgetPaise) * 100,
      isStretch,
      warnings: serviceItems.length > 0 ? [] : ['No assembly or service charge is configured.'],
      // Every build here is already inside the budget window, so balance counts most.
      score: Math.round(Math.min(budgetUse, 1) * 3000 + Math.max(0, 1 - imbalance) * 7000),
    });
  }

  // Within-budget builds first, then the ones that use the budget best.
  builds.sort((a, b) => Number(a.isStretch) - Number(b.isStretch) || b.score - a.score || a.id.localeCompare(b.id));
  const unique = builds.filter((build, index) =>
    builds.findIndex((candidate) => candidate.items.map((item) => item.productId).join('|') ===
      build.items.map((item) => item.productId).join('|')) === index
  );
  return {
    builds: unique.slice(0, config.maxBuildsShown),
    ...(unique.length === 0
      ? { reason: 'NO_COMPATIBLE_SET' as const, missingCategories: [...missing].sort() }
      : {}),
  };
}
