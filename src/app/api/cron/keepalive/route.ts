import crypto from 'crypto';
import { NextRequest, NextResponse } from 'next/server';
import { getSupabaseAdmin } from '@/lib/supabase/admin';

export const dynamic = 'force-dynamic';

function authorized(request: NextRequest): boolean {
  const secret = process.env.CRON_SECRET;
  if (!secret) return false;
  // Vercel Cron sends "Authorization: Bearer <CRON_SECRET>".
  const given = Buffer.from(request.headers.get('authorization') ?? '');
  const expected = Buffer.from(`Bearer ${secret}`);
  return given.length === expected.length && crypto.timingSafeEqual(given, expected);
}

/**
 * Daily database write (vercel.json cron). Supabase pauses a free project
 * after a week without activity; a real write each day keeps it awake even
 * when the shop gets no visitors.
 */
export async function GET(request: NextRequest) {
  if (!authorized(request)) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });

  const db = getSupabaseAdmin();
  if (!db) return NextResponse.json({ error: 'Database is not configured' }, { status: 503 });

  const pingedAt = new Date().toISOString();
  const { error } = await db.from('keepalive').upsert({ id: 1, pinged_at: pingedAt });
  if (error) {
    console.error('[keepalive] write failed:', error.message);
    return NextResponse.json({ error: 'Keepalive write failed' }, { status: 503 });
  }
  return NextResponse.json({ ok: true, pingedAt });
}
