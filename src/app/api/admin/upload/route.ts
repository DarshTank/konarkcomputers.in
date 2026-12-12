/**
 * Mints a short-lived presigned upload URL for an admin.
 *
 * The browser then sends the bytes straight to Supabase Storage, so the storage
 * credentials stay on the server and the upload is not bound by the request
 * body size limit of a serverless function.
 */
import { NextRequest, NextResponse } from 'next/server';
import { verifyAdminRequest } from '@/lib/auth/admin';
import {
  createSignedUpload,
  getPublicUrl,
  isStorageConfigured,
  getBucket,
} from '@/lib/storage/supabase';

/** Uploads under this prefix are category images, a separate feature from
 *  per-product photos, so they are not gated by the product-image flag. */
const CATEGORY_PREFIX = 'categories/';
const PRODUCT_PREFIX = 'products/';
const ALLOWED_TYPES = ['image/jpeg', 'image/png', 'image/webp'];
const MAX_BYTES = 5 * 1024 * 1024;

export async function POST(request: NextRequest): Promise<NextResponse> {
  const admin = await verifyAdminRequest(request);
  if (!admin) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }

  if (!isStorageConfigured()) {
    return NextResponse.json(
      { error: 'Image storage is not configured. Set the SUPABASE_S3_* variables.' },
      { status: 503 }
    );
  }

  let body: { pathname?: string; contentType?: string; size?: number };
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: 'Invalid request body' }, { status: 400 });
  }

  const pathname = String(body.pathname || '').replace(/^\/+/, '');
  const contentType = String(body.contentType || '');
  const size = Number(body.size || 0);

  // Confine uploads to known prefixes and reject traversal, so an admin session
  // cannot be used to write anywhere in the bucket.
  const inAllowedFolder =
    pathname.startsWith(CATEGORY_PREFIX) || pathname.startsWith(PRODUCT_PREFIX);
  if (!inAllowedFolder || pathname.includes('..')) {
    return NextResponse.json(
      { error: `Uploads must be under ${CATEGORY_PREFIX} or ${PRODUCT_PREFIX}` },
      { status: 400 }
    );
  }

  if (pathname.startsWith(PRODUCT_PREFIX) && process.env.NEXT_PUBLIC_ENABLE_PRODUCT_IMAGES !== 'true') {
    return NextResponse.json(
      { error: 'Product image uploads are disabled via feature flag (NEXT_PUBLIC_ENABLE_PRODUCT_IMAGES=false)' },
      { status: 403 }
    );
  }

  if (!ALLOWED_TYPES.includes(contentType)) {
    return NextResponse.json(
      { error: `Unsupported image type. Allowed: ${ALLOWED_TYPES.join(', ')}` },
      { status: 400 }
    );
  }

  if (!Number.isFinite(size) || size <= 0 || size > MAX_BYTES) {
    return NextResponse.json({ error: 'Images must be 5 MB or smaller.' }, { status: 400 });
  }

  const signed = await createSignedUpload(pathname, contentType);
  if (!signed) {
    return NextResponse.json({ error: 'Could not prepare the upload.' }, { status: 502 });
  }

  return NextResponse.json({
    bucket: getBucket(),
    path: signed.key,
    uploadUrl: signed.url,
    publicUrl: getPublicUrl(pathname),
  });
}
