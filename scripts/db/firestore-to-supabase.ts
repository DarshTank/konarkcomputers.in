/**
 * One-time move of the Firestore data into Supabase.
 *
 *   npx tsx scripts/db/firestore-to-supabase.ts export
 *       Reads every Firestore collection once and writes a local JSON backup to
 *       backups/firestore-<timestamp>/ (gitignored: it holds customer quotes).
 *
 *   npx tsx scripts/db/firestore-to-supabase.ts import backups/firestore-<timestamp>          (dry run)
 *   npx tsx scripts/db/firestore-to-supabase.ts import backups/firestore-<timestamp> --write  (writes)
 *       Loads that backup into Supabase, then reads every table back and checks
 *       each record matches the backup exactly. Safe to re-run: records are
 *       upserted by id, audit entries are de-duplicated by their Firestore id.
 *
 * Export is separate so the Firestore free quota (50k reads/day) is spent once.
 * This file is the last user of firebase-admin; delete it with Firebase.
 */
import fs from 'node:fs';
import path from 'node:path';
import { loadEnvConfig } from '@next/env';

loadEnvConfig(process.cwd());

type Doc = Record<string, unknown> & { id: string };

/** Firestore collection -> Supabase table (null: not migrated). */
const COLLECTIONS: Record<string, string | null> = {
  categories: 'categories',
  brands: 'brands',
  attributeDefinitions: 'attribute_definitions',
  compatibilityRules: 'compatibility_rules',
  services: 'services',
  products: 'products',
  buildProfiles: 'build_profiles',
  settings: 'settings',
  quotes: 'quotes',
  counters: null, // replaced by quote_counters, rebuilt from the quotes themselves
  adminAudit: 'admin_audit',
  rateLimits: null, // short-lived windows; nothing worth keeping
  users: null, // unused: admins are the allowlist in src/lib/constants/auth.ts
};
const SKIP_SETTINGS = new Set(['ping']); // written by the old client-side seed connectivity test

/** Firestore values -> plain JSON, with timestamps as { seconds, nanoseconds } like the app writes them. */
function normalize(value: unknown): unknown {
  if (value === null || value === undefined) return value ?? null;
  if (Array.isArray(value)) return value.map(normalize);
  if (value instanceof Date) {
    const ms = value.getTime();
    return { seconds: Math.floor(ms / 1000), nanoseconds: (ms % 1000) * 1e6 };
  }
  if (typeof value === 'object') {
    const v = value as Record<string, unknown> & { toDate?: unknown; seconds?: unknown; nanoseconds?: unknown; _seconds?: unknown; _nanoseconds?: unknown; path?: unknown; latitude?: unknown };
    if (typeof v.toDate === 'function' && typeof v.seconds === 'number') {
      return { seconds: v.seconds, nanoseconds: (v.nanoseconds as number) ?? 0 };
    }
    if (typeof v._seconds === 'number' && Object.keys(v).every((k) => k === '_seconds' || k === '_nanoseconds')) {
      return { seconds: v._seconds, nanoseconds: (v._nanoseconds as number) ?? 0 };
    }
    if (v.constructor?.name === 'DocumentReference' && typeof v.path === 'string') return v.path;
    const out: Record<string, unknown> = {};
    for (const [key, inner] of Object.entries(value)) {
      if (inner !== undefined) out[key] = normalize(inner);
    }
    return out;
  }
  return value;
}

/** Key-order-independent JSON, for comparing a record with its round trip through jsonb. */
function canonical(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(canonical).join(',')}]`;
  if (value && typeof value === 'object') {
    return `{${Object.keys(value).sort().map((k) => `${JSON.stringify(k)}:${canonical((value as Record<string, unknown>)[k])}`).join(',')}}`;
  }
  return JSON.stringify(value);
}

/** firebase-admin, configured from the FIREBASE_* variables the app used to read. */
async function openFirestore() {
  const { initializeApp, getApps, cert, applicationDefault } = await import('firebase-admin/app');
  const { getFirestore } = await import('firebase-admin/firestore');
  const { FIREBASE_PROJECT_ID: projectId, FIREBASE_CLIENT_EMAIL: clientEmail, FIREBASE_PRIVATE_KEY: privateKey } = process.env;
  if (!projectId || !((clientEmail && privateKey) || process.env.GOOGLE_APPLICATION_CREDENTIALS)) {
    throw new Error('Set FIREBASE_PROJECT_ID plus FIREBASE_CLIENT_EMAIL/FIREBASE_PRIVATE_KEY (or GOOGLE_APPLICATION_CREDENTIALS) in .env to export.');
  }
  const credential = clientEmail && privateKey
    ? cert({ projectId, clientEmail, privateKey: privateKey.replace(/\\n/g, '\n') })
    : applicationDefault();
  const app = getApps()[0] ?? initializeApp({ credential, projectId });
  const databaseId = process.env.NEXT_PUBLIC_FIREBASE_DATABASE_ID;
  return databaseId && databaseId !== 'default' && databaseId !== '(default)'
    ? getFirestore(app, databaseId)
    : getFirestore(app);
}

async function exportFirestore() {
  const db = await openFirestore();

  const dir = path.join('backups', `firestore-${new Date().toISOString().replace(/[:.]/g, '-')}`);
  fs.mkdirSync(dir, { recursive: true });

  const listed = (await db.listCollections()).map((c) => c.id);
  const unknown = listed.filter((name) => !(name in COLLECTIONS));
  if (unknown.length) console.warn(`! Collections not in the migration map (backed up, not imported): ${unknown.join(', ')}`);

  let reads = 0;
  for (const name of listed) {
    const snap = await db.collection(name).get();
    reads += snap.size;
    const docs = snap.docs.map((d) => ({ ...(normalize(d.data()) as Record<string, unknown>), id: d.id }));
    fs.writeFileSync(path.join(dir, `${name}.json`), JSON.stringify(docs, null, 1));
    console.log(`  ${name.padEnd(22)} ${String(docs.length).padStart(6)} docs`);
  }
  console.log(`\nBacked up ${listed.length} collections (${reads} reads) to ${dir}`);
}

function readBackup(dir: string, name: string): Doc[] {
  const file = path.join(dir, `${name}.json`);
  return fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, 'utf8')) : [];
}

async function importBackup(dir: string, write: boolean) {
  if (!fs.existsSync(dir)) throw new Error(`No backup at ${dir}`);
  const store = await import('../../src/lib/db/store');
  const { getSupabaseAdmin } = await import('../../src/lib/supabase/admin');
  const supabase = getSupabaseAdmin();
  if (!supabase) throw new Error('Supabase is not configured (NEXT_PUBLIC_SUPABASE_URL / SUPABASE_SECRET_KEY).');

  const problems: string[] = [];

  // Quote numbers are unique in Postgres; Firestore never enforced that.
  const quotes = readBackup(dir, 'quotes');
  const byNumber = new Map<string, string[]>();
  for (const q of quotes) {
    const n = String(q.quoteNumber ?? '');
    byNumber.set(n, [...(byNumber.get(n) ?? []), q.id]);
  }
  for (const [n, ids] of byNumber) if (ids.length > 1) problems.push(`quote number ${n || '(missing)'} is shared by ${ids.join(', ')}`);
  const tokens = new Set<string>();
  for (const q of quotes) {
    if (!q.publicToken) problems.push(`quote ${q.id} has no public token`);
    else if (tokens.has(String(q.publicToken))) problems.push(`quote ${q.id} repeats a public token`);
    tokens.add(String(q.publicToken));
    if (!(q.createdAt as { seconds?: number } | undefined)?.seconds) problems.push(`quote ${q.id} has no createdAt.seconds`);
  }
  if (problems.length) {
    console.error('Cannot import until these are resolved:\n  ' + problems.join('\n  '));
    process.exitCode = 1;
    return;
  }

  const plan: Array<{ table: string; docs: Doc[] }> = [];
  for (const [collection, table] of Object.entries(COLLECTIONS)) {
    if (!table || table === 'admin_audit') continue;
    let docs = readBackup(dir, collection);
    if (table === 'settings') docs = docs.filter((d) => !SKIP_SETTINGS.has(d.id));
    plan.push({ table, docs });
  }
  const audit = readBackup(dir, 'adminAudit');

  // Continue numbering after the highest number already issued each year.
  const counters = new Map<number, number>();
  for (const q of quotes) {
    const m = /^KQ-(\d{4})-(\d+)$/.exec(String(q.quoteNumber));
    if (m) counters.set(Number(m[1]), Math.max(counters.get(Number(m[1])) ?? 0, Number(m[2])));
  }

  console.log(`${write ? 'Importing' : 'Dry run (add --write to import)'} from ${dir}`);
  for (const { table, docs } of plan) console.log(`  ${table.padEnd(22)} ${String(docs.length).padStart(6)} records`);
  console.log(`  ${'admin_audit'.padEnd(22)} ${String(audit.length).padStart(6)} entries`);
  console.log(`  quote_counters: ${[...counters].map(([y, n]) => `${y} -> next ${n + 1}`).join(', ') || 'none'}`);
  if (!write) return;

  for (const { table, docs } of plan) await store.putDocs(table as never, docs);

  // Audit: append entries not already imported (re-runs are no-ops).
  const { data: existingAudit, error: auditReadError } = await supabase.from('admin_audit').select('doc->>sourceId');
  if (auditReadError) throw auditReadError;
  const seen = new Set((existingAudit ?? []).map((r) => Object.values(r)[0]));
  const newAudit = audit.filter((a) => !seen.has(a.id)).map(({ id, ...doc }) => {
    const seconds = (doc.timestamp as { seconds?: number } | undefined)?.seconds;
    return { doc: { ...doc, sourceId: id }, ...(seconds ? { created_at: new Date(seconds * 1000).toISOString() } : {}) };
  });
  for (let i = 0; i < newAudit.length; i += 500) {
    const { error } = await supabase.from('admin_audit').insert(newAudit.slice(i, i + 500));
    if (error) throw error;
  }

  for (const [year, last] of counters) {
    // Never move a counter backwards (quotes may already have been issued on Supabase).
    const { data } = await supabase.from('quote_counters').select('last_number').eq('year', year).maybeSingle();
    if (!data || data.last_number < last) {
      const { error } = await supabase.from('quote_counters').upsert({ year, last_number: last });
      if (error) throw error;
    }
  }

  // Verify: every record reads back identical to the backup.
  console.log('\nVerifying...');
  let failed = 0;
  for (const { table, docs } of plan) {
    const stored = new Map((await store.getDocs<Doc>(table as never, docs.map((d) => d.id))).map((d) => [d.id, d]));
    const bad = docs.filter((d) => !stored.has(d.id) || canonical(stored.get(d.id)) !== canonical(d));
    failed += bad.length;
    console.log(`  ${bad.length ? 'FAIL' : 'ok  '}  ${table.padEnd(22)} ${docs.length - bad.length}/${docs.length} identical${bad.length ? ` (e.g. ${bad.slice(0, 3).map((d) => d.id).join(', ')})` : ''}`);
  }
  const { count: auditCount } = await supabase
    .from('admin_audit')
    .select('id', { count: 'exact', head: true })
    .in('doc->>sourceId', audit.length ? audit.map((a) => a.id) : ['-']);
  console.log(`  ${auditCount === audit.length ? 'ok  ' : 'FAIL'}  ${'admin_audit'.padEnd(22)} ${auditCount}/${audit.length} imported`);
  if (auditCount !== audit.length) failed++;

  // Quote totals, explicitly: the money must survive the move to the paisa.
  const totals = (q: Doc) => canonical([q.quoteNumber, (q as { totals?: unknown }).totals]);
  const storedQuotes = new Map((await store.getDocs<Doc>('quotes', quotes.map((q) => q.id))).map((q) => [q.id, q]));
  const moneyBad = quotes.filter((q) => totals(q) !== totals(storedQuotes.get(q.id) ?? ({} as Doc)));
  console.log(`  ${moneyBad.length ? 'FAIL' : 'ok  '}  quote totals           ${quotes.length - moneyBad.length}/${quotes.length} match`);
  failed += moneyBad.length;

  console.log(failed ? `\n${failed} problem(s): do not switch over yet.` : '\nAll data verified.');
  if (failed) process.exitCode = 1;
}

const [command, dir] = process.argv.slice(2);
const run = command === 'export' ? exportFirestore()
  : command === 'import' && dir ? importBackup(dir, process.argv.includes('--write'))
  : Promise.reject(new Error('Usage: export | import <backup-dir> [--write]'));
run.catch((error) => {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
});
