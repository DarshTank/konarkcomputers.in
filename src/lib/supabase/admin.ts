// Server-only Supabase client authenticated with the secret key.
//
// The secret key bypasses row-level security, so this module must never be
// imported into client components, and the key must never be given a
// NEXT_PUBLIC_ prefix. Every table is locked to browser roles (see
// supabase/migrations); all data access goes through this client.

import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import WebSocket from 'ws';

let client: SupabaseClient | null = null;

export function isSupabaseConfigured(): boolean {
  return Boolean(process.env.NEXT_PUBLIC_SUPABASE_URL && process.env.SUPABASE_SECRET_KEY);
}

/** The shared server client, or null when the environment is not configured. */
export function getSupabaseAdmin(): SupabaseClient | null {
  if (client) return client;
  if (!isSupabaseConfigured()) return null;

  client = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.SUPABASE_SECRET_KEY!, {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
    // Realtime is never used, but supabase-js builds its client up front and
    // throws on Node 20, which has no global WebSocket. Hand it the ws package.
    realtime: { transport: WebSocket as unknown as typeof globalThis.WebSocket },
    // No fetch override. Next.js 15 does not cache fetches by default; forcing
    // `cache: 'no-store'` here would also turn every page that reads the
    // database (even through unstable_cache) into a per-request page, losing
    // the 5-minute regeneration of /products, /sitemap and friends.
  });
  return client;
}
