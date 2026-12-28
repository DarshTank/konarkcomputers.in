/**
 * Whitelist of authorized administrators for Konark Computers Backoffice.
 * Only these Google accounts are permitted to authenticate and access /admin.
 */
export const ALLOWED_ADMIN_EMAILS = [
  'darshtank05@gmail.com',
  'omni1715@gmail.com',
] as const;

/**
 * Whether a verified session token belongs to an admin: signed in through Google
 * (recorded as 'oauth' or 'id_token') with an address on the list above. The one
 * test behind the middleware, the admin pages and every admin API handler.
 */
export function isAdminClaims(claims: unknown): boolean {
  const { sub, email, amr } = (claims ?? {}) as { sub?: string; email?: string; amr?: Array<{ method?: string }> };
  const viaGoogle =
    Array.isArray(amr) && amr.some((entry) => entry?.method === 'oauth' || entry?.method === 'id_token');
  return Boolean(sub) && viaGoogle && isAllowedAdminEmail(email);
}

export function isAllowedAdminEmail(email?: string | null): boolean {
  if (!email) return false;
  const normalized = email.trim().toLowerCase();
  return ALLOWED_ADMIN_EMAILS.some((allowed) => allowed.toLowerCase() === normalized);
}

