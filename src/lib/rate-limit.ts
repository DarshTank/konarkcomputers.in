import crypto from 'crypto';
import { isSupabaseConfigured } from './supabase/admin';
import { callRpc } from './db/store';

export interface RateLimitPolicy { limit: number; windowMs: number }
export interface RateLimitResult { allowed: boolean; remaining: number; resetAt: number }

const buckets = new Map<string, { count: number; resetAt: number }>();

export function checkRateLimit(key: string, policy: RateLimitPolicy, now = Date.now()): RateLimitResult {
  const current = buckets.get(key);
  if (!current || now >= current.resetAt) {
    const resetAt = now + policy.windowMs;
    buckets.set(key, { count: 1, resetAt });
    return { allowed: true, remaining: Math.max(0, policy.limit - 1), resetAt };
  }
  if (current.count >= policy.limit) {
    return { allowed: false, remaining: 0, resetAt: current.resetAt };
  }
  current.count += 1;
  return { allowed: true, remaining: policy.limit - current.count, resetAt: current.resetAt };
}

export function rateLimitKey(request: Request, scope: string): string {
  const forwarded = request.headers.get('x-forwarded-for')?.split(',')[0]?.trim();
  return `${scope}:${forwarded || request.headers.get('x-real-ip') || 'anonymous'}`;
}

/** Shared across serverless instances through an atomic database function.
 * Falls back to the in-process limiter when the database is not configured
 * (local development) or unreachable: a database outage should not take the
 * contact and quote forms down with it. */
export async function checkSharedRateLimit(key: string, policy: RateLimitPolicy): Promise<RateLimitResult> {
  if (!isSupabaseConfigured()) return checkRateLimit(key, policy);
  try {
    const rows = await callRpc<Array<{ allowed: boolean; remaining: number; reset_at: number }>>('check_rate_limit', {
      p_key: crypto.createHash('sha256').update(key).digest('hex'),
      p_limit: policy.limit,
      p_window_ms: policy.windowMs,
    });
    const row = rows[0];
    return { allowed: row.allowed, remaining: row.remaining, resetAt: Number(row.reset_at) };
  } catch (error) {
    console.warn('[rate-limit] shared limiter unavailable, using local limiter:', error);
    return checkRateLimit(key, policy);
  }
}

export const PUBLIC_API_POLICY: RateLimitPolicy = { limit: 30, windowMs: 10 * 60 * 1000 };
export const QUOTE_API_POLICY: RateLimitPolicy = { limit: 10, windowMs: 10 * 60 * 1000 };
