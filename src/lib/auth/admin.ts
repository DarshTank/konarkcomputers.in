// Admin authentication for route handlers: server-side only.
//
// An admin is a Supabase Auth user (Google sign-in) whose verified email is on
// the allowlist in src/lib/constants/auth.ts. The session lives in cookies set
// by @supabase/ssr; the middleware keeps it refreshed.

import { NextResponse } from 'next/server';
import { createServerClient } from '@supabase/ssr';
import { isAllowedAdminEmail } from '@/lib/constants/auth';
import type { AdminRole } from '@/lib/db/types';

export interface VerifiedUser {
  uid: string;
  email: string;
  role: AdminRole;
}

export function isAuthConfigured(): boolean {
  return Boolean(process.env.NEXT_PUBLIC_SUPABASE_URL && process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY);
}

function parseCookies(header: string | null): Array<{ name: string; value: string }> {
  if (!header) return [];
  return header.split(';').flatMap((part) => {
    const index = part.indexOf('=');
    if (index < 0) return [];
    const name = part.slice(0, index).trim();
    const raw = part.slice(index + 1).trim();
    let value = raw;
    try { value = decodeURIComponent(raw); } catch {}
    return name ? [{ name, value }] : [];
  });
}

/**
 * The signed-in admin behind this request, or null.
 *
 * SECURITY: the access token's signature is verified (getClaims checks it
 * against the project's published signing keys) before anything in it is
 * trusted. The session must also have been created by Google OAuth: if the
 * project ever allowed email/password sign-up, someone could otherwise
 * register an allowlisted address with a password and be treated as admin.
 */
export async function verifyAdminRequest(request: Request): Promise<VerifiedUser | null> {
  if (!isAuthConfigured()) return null;
  try {
    const supabase = createServerClient(
      process.env.NEXT_PUBLIC_SUPABASE_URL!,
      process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY!,
      {
        cookies: {
          getAll: () => parseCookies(request.headers.get('cookie')),
          // Refreshing happens in middleware, which can write cookies.
          setAll: () => {},
        },
      }
    );
    const { data, error } = await supabase.auth.getClaims();
    if (error || !data?.claims) return null;

    const claims = data.claims as { sub?: string; email?: string; amr?: Array<{ method?: string }> };
    // Google sign-in (signInWithIdToken) is recorded as 'oauth'; 'id_token' is
    // accepted too in case Supabase ever reports that grant separately.
    const viaGoogle =
      Array.isArray(claims.amr) &&
      claims.amr.some((entry) => entry?.method === 'oauth' || entry?.method === 'id_token');
    const email = (claims.email || '').trim().toLowerCase();
    if (!claims.sub || !viaGoogle || !isAllowedAdminEmail(email)) return null;
    return { uid: claims.sub, email, role: 'admin' };
  } catch {
    return null;
  }
}

/** Standard response for an admin API request without a valid admin session. */
export function unauthorizedResponse(): NextResponse {
  return NextResponse.json({ error: 'Unauthorized admin access' }, { status: 401 });
}
