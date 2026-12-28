import { NextRequest, NextResponse } from 'next/server';
import { revalidateTag } from 'next/cache';
import { verifyAdminRequest } from '@/lib/auth/admin';
import { BUDGET_RANGES_CACHE_TAG } from '@/lib/builds/budget-ranges';
import { invalidateProductCaches } from '@/lib/db/product-cache';

export const dynamic = 'force-dynamic';

/**
 * Clears every cached copy of the catalog (categories, attributes, rules, products).
 * Use after editing the database outside the admin panel (e.g. in the Supabase dashboard).
 */
export async function POST(request: NextRequest) {
  const admin = await verifyAdminRequest(request);
  if (!admin) {
    return NextResponse.json({ error: 'Unauthorized admin access' }, { status: 401 });
  }
  try { revalidateTag('catalog'); } catch {}
  // Re-reads the saved budget range; it is not worked out again here.
  try { revalidateTag(BUDGET_RANGES_CACHE_TAG); } catch {}
  invalidateProductCaches(null, { membershipChanged: true });
  return NextResponse.json({ success: true, message: 'Catalog and product caches cleared.' });
}
