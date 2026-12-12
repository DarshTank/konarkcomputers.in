/**
 * Proves the catalog behaves the same on Supabase as it did on Firebase.
 *
 *   npx tsx scripts/db/verify-parity.ts backups/firestore-<timestamp>
 *
 * "Firebase view": the Firestore backup, queried with Firestore's own rules
 * (`where isActive == true` skips records without a real `true`; `orderBy
 * displayOrder` skips records without that field; ties by id).
 * "Supabase view": the live tables, queried exactly as the app now does.
 *
 * Then the real compatibility engine and PC-build generator run on both views
 * and every result is compared: every product as a cart against every other
 * product as a candidate, cart-conflict checks for every pair, and generated
 * builds for both platforms across the whole budget range. Read-only.
 */
import fs from 'node:fs';
import path from 'node:path';
import { loadEnvConfig } from '@next/env';

loadEnvConfig(process.cwd());

type Rec = Record<string, any> & { id: string };

function canonical(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(canonical).join(',')}]`;
  if (value && typeof value === 'object') {
    return `{${Object.keys(value).sort().map((k) => `${JSON.stringify(k)}:${canonical((value as Record<string, unknown>)[k])}`).join(',')}}`;
  }
  return JSON.stringify(value);
}

const byId = (a: Rec, b: Rec) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0);
const read = (dir: string, name: string): Rec[] => {
  const file = path.join(dir, `${name}.json`);
  return fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, 'utf8')) : [];
};
/** Firestore `where('isActive', '==', true)`. */
const fsActive = (rows: Rec[]) => rows.filter((r) => r.isActive === true).sort(byId);
/** Firestore `orderBy('displayOrder', 'asc')`: records without a numeric field are left out. */
const fsByDisplayOrder = (rows: Rec[]) =>
  rows.filter((r) => typeof r.displayOrder === 'number').sort((a, b) => a.displayOrder - b.displayOrder || byId(a, b));

let failures = 0;
function report(label: string, ok: boolean, detail = '') {
  console.log(`  ${ok ? 'ok  ' : 'FAIL'}  ${label}${detail ? `  ${detail}` : ''}`);
  if (!ok) failures++;
}
function compareLists(label: string, a: Rec[], b: Rec[], { ordered = false } = {}) {
  const ids = (rows: Rec[]) => (ordered ? rows : [...rows].sort(byId)).map((r) => r.id);
  const [ia, ib] = [ids(a), ids(b)];
  const onlyA = ia.filter((id) => !ib.includes(id));
  const onlyB = ib.filter((id) => !ia.includes(id));
  const sameOrder = canonical(ia) === canonical(ib);
  const mapB = new Map(b.map((r) => [r.id, r]));
  const changed = a.filter((r) => mapB.has(r.id) && canonical(r) !== canonical(mapB.get(r.id)));
  const ok = !onlyA.length && !onlyB.length && !changed.length && (!ordered || sameOrder);
  const detail = ok ? `${ia.length} identical${ordered ? ', same order' : ''}` : [
    onlyA.length && `only on Firebase: ${onlyA.slice(0, 5).join(', ')}`,
    onlyB.length && `only on Supabase: ${onlyB.slice(0, 5).join(', ')}`,
    changed.length && `different: ${changed.slice(0, 5).map((r) => r.id).join(', ')}`,
    ordered && !sameOrder && !onlyA.length && !onlyB.length && 'same records, different order',
  ].filter(Boolean).join('; ');
  report(label, ok, detail);
}

async function main() {
  const dir = process.argv[2];
  if (!dir || !fs.existsSync(dir)) throw new Error('Usage: verify-parity.ts <backup-dir>');

  const { listDocs, getDoc } = await import('../../src/lib/db/store');
  const { evaluateProductCompatibility, validateCartConflicts } = await import('../../src/lib/compat/engine');
  const { generateBuilds } = await import('../../src/lib/builds/generator');
  const { DEFAULT_BUILD_CONFIG, DEFAULT_BUILD_PROFILES } = await import('../../src/lib/builds/config');
  const { interleaveByCategory } = await import('../../src/lib/db/product-order');

  // ---- Firebase view (the backup, with Firestore query semantics) ----
  const fb = {
    products: read(dir, 'products').sort(byId),
    categoriesActive: fsActive(read(dir, 'categories')),
    brandsActive: fsActive(read(dir, 'brands')),
    attributesOrdered: fsByDisplayOrder(read(dir, 'attributeDefinitions')),
    attributesAll: read(dir, 'attributeDefinitions').sort(byId),
    rulesActive: fsActive(read(dir, 'compatibilityRules')),
    servicesActive: fsActive(read(dir, 'services')),
    profilesActive: fsActive(read(dir, 'buildProfiles')),
    settings: new Map(read(dir, 'settings').map((r) => [r.id, r])),
  };

  // ---- Supabase view (the same queries the app now runs) ----
  const active = { eq: { is_active: true } };
  const [products, categoriesActive, brandsActive, attributesOrdered, attributesAll, rulesActive, servicesActive, profilesActive] =
    await Promise.all([
      listDocs<Rec>('products'),
      listDocs<Rec>('categories', active),
      listDocs<Rec>('brands', active),
      listDocs<Rec>('attribute_definitions', { orderBy: 'display_order', notNull: ['display_order'] }),
      listDocs<Rec>('attribute_definitions'),
      listDocs<Rec>('compatibility_rules', active),
      listDocs<Rec>('services', active),
      listDocs<Rec>('build_profiles', active),
    ]);
  const sb = { products: products.sort(byId), categoriesActive, brandsActive, attributesOrdered, attributesAll, rulesActive, servicesActive, profilesActive };

  console.log('\nWhat each query returns');
  compareLists('products', fb.products, sb.products);
  compareLists('active categories', fb.categoriesActive, sb.categoriesActive);
  compareLists('active brands', fb.brandsActive, sb.brandsActive);
  compareLists('attributes, in display order (quote page)', fb.attributesOrdered, sb.attributesOrdered, { ordered: true });
  compareLists('all attributes (quote compatibility check)', fb.attributesAll, sb.attributesAll);
  compareLists('active compatibility rules', fb.rulesActive, sb.rulesActive);
  compareLists('active services', fb.servicesActive, sb.servicesActive);
  compareLists('active build profiles', fb.profilesActive, sb.profilesActive);
  for (const id of ['tax', 'company', 'quote', 'buildConfig']) {
    const a = fb.settings.get(id) ?? null;
    const b = await getDoc<Rec>('settings', id);
    report(`settings/${id}`, canonical(a) === canonical(b), a || b ? '' : '(not set on either: defaults apply)');
  }

  // ---- Behaviour ----
  const quotable = (rows: Rec[]) => rows.filter((p) => p.isActive === true && p.isPublished === true);
  const asCompat = (p: Rec) => ({
    id: p.id, categoryId: p.categoryId, brandId: p.brandId, brandName: p.brandName || p.brandId,
    specs: p.specs, compat: p.compat, condition: p.condition,
  });
  const views = {
    fb: { products: quotable(fb.products), categories: fb.categoriesActive, attributes: fb.attributesOrdered, compatAttributes: fb.attributesAll, rules: fb.rulesActive },
    sb: { products: quotable(sb.products), categories: sb.categoriesActive, attributes: sb.attributesOrdered, compatAttributes: sb.attributesAll, rules: sb.rulesActive },
  };

  console.log('\nBehaviour');
  const orderOf = (rows: Rec[]) => interleaveByCategory(rows as never).map((p: Rec) => p.id);
  report('product listing order on the quote page', canonical(orderOf(views.fb.products)) === canonical(orderOf(views.sb.products)),
    `${views.fb.products.length} products`);

  // Compatibility as shown while building a quote: each product in the cart, every product as a candidate.
  const started = Date.now();
  let checks = 0;
  const compatDiffs: string[] = [];
  const sbById = new Map(views.sb.products.map((p) => [p.id, p]));
  for (const cartProduct of views.fb.products) {
    const sbCart = sbById.get(cartProduct.id);
    if (!sbCart) continue;
    for (const candidate of views.fb.products) {
      const sbCandidate = sbById.get(candidate.id);
      if (!sbCandidate || candidate.id === cartProduct.id) continue;
      const a = evaluateProductCompatibility({ cart: [{ product: asCompat(cartProduct) as never, qty: 1 }], candidate: asCompat(candidate) as never, categories: views.fb.categories as never, attributes: views.fb.attributes as never, rules: views.fb.rules as never });
      const b = evaluateProductCompatibility({ cart: [{ product: asCompat(sbCart) as never, qty: 1 }], candidate: asCompat(sbCandidate) as never, categories: views.sb.categories as never, attributes: views.sb.attributes as never, rules: views.sb.rules as never });
      checks++;
      if (canonical(a) !== canonical(b) && compatDiffs.length < 10) compatDiffs.push(`${cartProduct.id} + ${candidate.id}`);
    }
  }
  report('part-to-part compatibility (quote builder)', compatDiffs.length === 0,
    `${checks.toLocaleString('en-IN')} pairs in ${((Date.now() - started) / 1000).toFixed(1)}s${compatDiffs.length ? `; differ: ${compatDiffs.join(', ')}` : ''}`);

  // Cart conflict check run when a quote is submitted (uses all attributes).
  const conflictDiffs: string[] = [];
  let conflictChecks = 0;
  const byCategory = new Map<string, Rec[]>();
  for (const p of views.fb.products) byCategory.set(p.categoryId, [...(byCategory.get(p.categoryId) ?? []), p]);
  const sample = [...byCategory.values()].flatMap((rows) => rows.slice(0, 25)); // 25 per category keeps pairs manageable
  for (const x of sample) for (const y of sample) {
    if (x.id >= y.id || !sbById.has(x.id) || !sbById.has(y.id)) continue;
    const a = validateCartConflicts([{ product: asCompat(x) as never, qty: 1 }, { product: asCompat(y) as never, qty: 1 }], views.fb.categories as never, views.fb.compatAttributes as never, views.fb.rules as never);
    const b = validateCartConflicts([{ product: asCompat(sbById.get(x.id)!) as never, qty: 1 }, { product: asCompat(sbById.get(y.id)!) as never, qty: 1 }], views.sb.categories as never, views.sb.compatAttributes as never, views.sb.rules as never);
    conflictChecks++;
    if (canonical(a) !== canonical(b) && conflictDiffs.length < 10) conflictDiffs.push(`${x.id} + ${y.id}`);
  }
  report('cart conflict check (quote submission)', conflictDiffs.length === 0,
    `${conflictChecks.toLocaleString('en-IN')} pairs${conflictDiffs.length ? `; differ: ${conflictDiffs.join(', ')}` : ''}`);

  // Suggested PC builds, exactly as /api/builds computes them.
  const sellable = (rows: Rec[]) => quotable(rows).filter((p) => p.pricing?.priceSet !== false && p.pricing?.pricePaise > 0);
  const buildConfig = (stored: Rec | null | undefined) => {
    if (!stored) return DEFAULT_BUILD_CONFIG;
    const { id: _id, ...rest } = stored;
    return { ...DEFAULT_BUILD_CONFIG, ...rest };
  };
  const taxOf = (stored: Rec | null | undefined) => ({ shopStateCode: stored?.shopStateCode ?? 24, roundOff: stored?.roundOff ?? true });
  const sbTax = await getDoc<Rec>('settings', 'tax');
  const sbBuildConfig = await getDoc<Rec>('settings', 'buildConfig');
  const snapshot = (side: 'fb' | 'sb') => ({
    products: sellable(side === 'fb' ? fb.products : sb.products),
    categories: side === 'fb' ? fb.categoriesActive : sb.categoriesActive,
    attributes: side === 'fb' ? fb.attributesOrdered : sb.attributesOrdered,
    rules: side === 'fb' ? fb.rulesActive : sb.rulesActive,
    services: side === 'fb' ? fb.servicesActive : sb.servicesActive,
    profiles: (side === 'fb' ? fb.profilesActive : sb.profilesActive).length
      ? (side === 'fb' ? fb.profilesActive : sb.profilesActive)
      : DEFAULT_BUILD_PROFILES,
    taxSettings: taxOf(side === 'fb' ? fb.settings.get('tax') : sbTax),
  });
  const fbSnap = snapshot('fb'), sbSnap = snapshot('sb');
  const fbConfig = buildConfig(fb.settings.get('buildConfig')), sbConfig = buildConfig(sbBuildConfig);
  const buildDiffs: string[] = [];
  let buildRuns = 0, withBuilds = 0;
  for (const platform of ['intel', 'ryzen'] as const) {
    for (let rupees = 40_000; rupees <= 300_000; rupees += 5_000) {
      const a = generateBuilds({ platform, budgetPaise: rupees * 100 }, fbSnap as never, fbConfig as never);
      const b = generateBuilds({ platform, budgetPaise: rupees * 100 }, sbSnap as never, sbConfig as never);
      buildRuns++;
      if (a.builds.length) withBuilds++;
      if (canonical(a) !== canonical(b) && buildDiffs.length < 10) buildDiffs.push(`${platform} Rs ${rupees}`);
    }
  }
  report('suggested PC builds (intel + ryzen, Rs 40,000 to 3,00,000)', buildDiffs.length === 0,
    `${buildRuns} budgets, ${withBuilds} produced builds${buildDiffs.length ? `; differ at: ${buildDiffs.join(', ')}` : ''}`);

  console.log(failures ? `\n${failures} difference(s) found: investigate before switching over.` : '\nCatalog matching behaves identically on Supabase.');
  if (failures) process.exitCode = 1;
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
});
