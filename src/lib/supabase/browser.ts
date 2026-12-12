'use client';

// Browser Supabase client, used only for admin sign-in and sign-out.
// It holds the publishable key, which is safe to expose: every table refuses
// browser roles (see supabase/migrations), so this client can read no data.

import { createBrowserClient } from '@supabase/ssr';
import type { SupabaseClient } from '@supabase/supabase-js';

let client: SupabaseClient | null = null;

export function getSupabaseBrowser(): SupabaseClient {
  client ??= createBrowserClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY!
  );
  return client;
}
