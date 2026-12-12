/**
 * Applies pending SQL migrations from supabase/migrations/ to the database in
 * SUPABASE_DB_URL, in filename order, each in its own transaction.
 *
 *   npx tsx scripts/db/migrate.ts            apply pending migrations
 *   npx tsx scripts/db/migrate.ts --status   list applied / pending only
 *
 * Applied migrations are recorded in the `migrations` schema, which the
 * Supabase REST API does not expose (it serves `public` only).
 */
import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { loadEnvConfig } from '@next/env';
import { Client } from 'pg';

loadEnvConfig(process.cwd());

const DIR = path.resolve(process.cwd(), 'supabase/migrations');
const statusOnly = process.argv.includes('--status');

async function main() {
  const url = process.env.SUPABASE_DB_URL;
  if (!url) {
    console.error('SUPABASE_DB_URL is not set. Add it to .env (Supabase: Project Settings > Database > Connection string).');
    process.exit(1);
  }

  const client = new Client({ connectionString: url, ssl: { rejectUnauthorized: false } });
  await client.connect();
  try {
    await client.query(`
      create schema if not exists migrations;
      create table if not exists migrations.applied (
        name        text primary key,
        applied_at  timestamptz not null default now()
      );
    `);

    const applied = new Set(
      (await client.query<{ name: string }>('select name from migrations.applied')).rows.map((r) => r.name)
    );
    const files = readdirSync(DIR).filter((f) => f.endsWith('.sql')).sort();
    const pending = files.filter((f) => !applied.has(f));

    for (const f of files) console.log(`${applied.has(f) ? 'applied ' : 'PENDING '} ${f}`);
    if (statusOnly || pending.length === 0) {
      console.log(pending.length === 0 ? '\nDatabase is up to date.' : `\n${pending.length} pending.`);
      return;
    }

    for (const file of pending) {
      const sql = readFileSync(path.join(DIR, file), 'utf8');
      await client.query('begin');
      try {
        await client.query(sql);
        await client.query('insert into migrations.applied (name) values ($1)', [file]);
        await client.query('commit');
        console.log(`\nApplied ${file}`);
      } catch (error) {
        await client.query('rollback');
        console.error(`\nFailed on ${file}; rolled back, nothing from it was applied.`);
        throw error;
      }
    }
  } finally {
    await client.end();
  }
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
});
