// Document store over Supabase Postgres.
//
// Each table keeps the record exactly as the app uses it in a `doc` jsonb
// column (see supabase/migrations). This module is the only place that knows
// that shape: callers read and write plain objects with an `id`.

import { getSupabaseAdmin } from '@/lib/supabase/admin';

export type TableName =
  | 'categories'
  | 'brands'
  | 'attribute_definitions'
  | 'compatibility_rules'
  | 'services'
  | 'products'
  | 'build_profiles'
  | 'settings'
  | 'quotes';

type Primitive = string | number | boolean;
type Doc = Record<string, unknown>;

/** PostgREST on Supabase returns at most this many rows per request. */
const PAGE_SIZE = 1000;
/** Rows per write request; keeps request bodies comfortably small. */
const WRITE_CHUNK = 500;

export class StoreError extends Error {
  constructor(message: string, readonly code?: string) {
    super(message);
    this.name = 'StoreError';
  }
}

function db() {
  const client = getSupabaseAdmin();
  if (!client) throw new StoreError('Database is not configured (NEXT_PUBLIC_SUPABASE_URL / SUPABASE_SECRET_KEY).', 'NOT_CONFIGURED');
  return client;
}

function fail(action: string, error: { message: string; code?: string }): never {
  throw new StoreError(`${action}: ${error.message}`, error.code);
}

function toEntity<T>(row: { id: string; doc: Doc }): T {
  return { ...row.doc, id: row.id } as T;
}

/** The stored document never carries its own id; the row key is the id. */
function toStored(doc: Doc): Doc {
  const { id: _id, ...rest } = doc;
  return JSON.parse(JSON.stringify(rest)); // drops undefined, normalises Dates
}

export function isPlainObject(value: unknown): value is Doc {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
    && Object.getPrototypeOf(value) === Object.prototype;
}

/**
 * Merge semantics (as Firestore's `set(..., { merge: true })` had): nested objects are merged
 * key by key, everything else (including arrays) is replaced. `undefined`
 * values in the patch leave the existing value alone.
 */
export function deepMerge(target: Doc, patch: Doc): Doc {
  const out: Doc = { ...target };
  for (const [key, value] of Object.entries(patch)) {
    if (value === undefined) continue;
    out[key] = isPlainObject(value) && isPlainObject(out[key])
      ? deepMerge(out[key] as Doc, value)
      : value;
  }
  return out;
}

export interface ListOptions {
  /** Equality filters on table columns (generated columns such as category_id, is_active). */
  eq?: Record<string, Primitive>;
  /** Columns that must not be null (e.g. to match Firestore's orderBy, which skipped records without the field). */
  notNull?: string[];
  orderBy?: string;
  ascending?: boolean;
  limit?: number;
}

export async function getDoc<T>(table: TableName, id: string): Promise<T | null> {
  const { data, error } = await db().from(table).select('id, doc').eq('id', id).maybeSingle();
  if (error) fail(`Reading ${table}/${id}`, error);
  return data ? toEntity<T>(data) : null;
}

/** The documents with the given ids that exist, in no particular order. */
export async function getDocs<T>(table: TableName, ids: string[]): Promise<T[]> {
  const out: T[] = [];
  for (let i = 0; i < ids.length; i += WRITE_CHUNK) {
    const { data, error } = await db().from(table).select('id, doc').in('id', ids.slice(i, i + WRITE_CHUNK));
    if (error) fail(`Reading ${table}`, error);
    out.push(...(data ?? []).map((row) => toEntity<T>(row)));
  }
  return out;
}

/** Every matching row, paging past the 1,000-row response cap. */
export async function listDocs<T>(table: TableName, options: ListOptions = {}): Promise<T[]> {
  const { eq = {}, notNull = [], orderBy, ascending = true, limit } = options;
  const out: T[] = [];

  for (let from = 0; ; from += PAGE_SIZE) {
    const want = limit === undefined ? PAGE_SIZE : Math.min(PAGE_SIZE, limit - out.length);
    if (want <= 0) break;

    let query = db().from(table).select('id, doc');
    for (const [column, value] of Object.entries(eq)) query = query.eq(column, value);
    for (const column of notNull) query = query.not(column, 'is', null);
    // A total order is required for paging to be stable: ties are broken by id.
    if (orderBy) query = query.order(orderBy, { ascending });
    query = query.order('id', { ascending: true }).range(from, from + want - 1);

    const { data, error } = await query;
    if (error) fail(`Listing ${table}`, error);
    out.push(...(data ?? []).map((row) => toEntity<T>(row)));
    if (!data || data.length < want) break;
  }
  return out;
}

/** When each row was last saved (doc.updatedAt, in seconds), by id. Far smaller than the rows themselves. */
export async function listSavedTimes(table: TableName): Promise<Map<string, number | null>> {
  const out = new Map<string, number | null>();
  for (let from = 0; ; from += PAGE_SIZE) {
    const { data, error } = await db()
      .from(table)
      .select('id, seconds:doc->updatedAt->seconds')
      .order('id', { ascending: true })
      .range(from, from + PAGE_SIZE - 1);
    if (error) fail(`Listing ${table}`, error);
    const rows = (data ?? []) as unknown as { id: string; seconds: number | null }[];
    for (const row of rows) out.set(row.id, row.seconds);
    if (rows.length < PAGE_SIZE) return out;
  }
}

export async function countDocs(table: TableName, eq: Record<string, Primitive> = {}): Promise<number> {
  let query = db().from(table).select('id', { count: 'exact', head: true });
  for (const [column, value] of Object.entries(eq)) query = query.eq(column, value);
  const { count, error } = await query;
  if (error) fail(`Counting ${table}`, error);
  return count ?? 0;
}

/** Writes the whole document, replacing any existing one. */
export async function putDoc(table: TableName, id: string, doc: Doc): Promise<void> {
  const { error } = await db()
    .from(table)
    .upsert({ id, doc: toStored(doc), updated_at: new Date().toISOString() });
  if (error) fail(`Writing ${table}/${id}`, error);
}

/**
 * Merges `patch` into the stored document (creating it if absent) and returns
 * the result. `remove` lists top-level keys to delete (what Firestore's
 * FieldValue.delete() did).
 *
 * Read-modify-write, not atomic: two simultaneous edits to the same record
 * can lose one. Acceptable for admin edits by two people; do not use it for
 * counters (those are database functions).
 */
export async function mergeDoc(
  table: TableName,
  id: string,
  patch: Doc,
  options: { remove?: string[] } = {}
): Promise<Doc> {
  const current = (await getDoc<Doc>(table, id)) ?? {};
  const merged = deepMerge(current, patch);
  for (const key of options.remove ?? []) delete merged[key];
  await putDoc(table, id, merged);
  return { ...merged, id };
}

export async function putDocs(table: TableName, docs: Array<{ id: string } & Doc>): Promise<void> {
  const now = new Date().toISOString();
  for (let i = 0; i < docs.length; i += WRITE_CHUNK) {
    const rows = docs.slice(i, i + WRITE_CHUNK).map((d) => ({ id: d.id, doc: toStored(d), updated_at: now }));
    const { error } = await db().from(table).upsert(rows);
    if (error) fail(`Writing ${rows.length} rows to ${table}`, error);
  }
}

export async function deleteDoc(table: TableName, id: string): Promise<void> {
  const { error } = await db().from(table).delete().eq('id', id);
  if (error) fail(`Deleting ${table}/${id}`, error);
}

export async function deleteDocs(table: TableName, ids: string[]): Promise<void> {
  for (let i = 0; i < ids.length; i += WRITE_CHUNK) {
    const { error } = await db().from(table).delete().in('id', ids.slice(i, i + WRITE_CHUNK));
    if (error) fail(`Deleting from ${table}`, error);
  }
}

/** Appends an admin audit entry. Never throws: auditing must not block the edit it records. */
export async function appendAudit(entry: Doc): Promise<void> {
  try {
    const { error } = await db().from('admin_audit').insert({ doc: toStored(entry) });
    if (error) console.warn('[audit] write failed:', error.message);
  } catch (error) {
    console.warn('[audit] write failed:', error);
  }
}

export async function listAudit<T>(limit: number): Promise<T[]> {
  const { data, error } = await db()
    .from('admin_audit')
    .select('id, doc')
    .order('created_at', { ascending: false })
    .limit(limit);
  if (error) fail('Listing admin_audit', error);
  return (data ?? []).map((row) => ({ ...row.doc, id: String(row.id) }) as T);
}

export async function callRpc<T>(fn: string, args: Doc): Promise<T> {
  const { data, error } = await db().rpc(fn, args);
  if (error) fail(`Calling ${fn}`, error);
  return data as T;
}
