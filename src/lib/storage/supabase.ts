/**
 * Supabase Storage, reached over its S3-compatible API.
 *
 * Holds uploaded images. The bucket is PUBLIC: never store anything here that
 * is not meant for the whole internet (settings live in the database). The
 * credentials are S3 access keys, which are secret and
 * server-only; the browser never sees them. Uploads from the admin panel use a
 * short-lived presigned PUT URL minted here, so the bytes go straight to
 * Supabase and never pass through a route handler.
 *
 * Required environment:
 *   SUPABASE_URL                    https://<ref>.supabase.co
 *   SUPABASE_S3_ENDPOINT            https://<ref>.storage.supabase.co/storage/v1/s3
 *   SUPABASE_S3_REGION              e.g. ap-northeast-1
 *   SUPABASE_S3_ACCESS_KEY_ID       secret, server only
 *   SUPABASE_S3_SECRET_ACCESS_KEY   secret, server only
 *   SUPABASE_BUCKET                 bucket name
 */
import {
  S3Client,
  PutObjectCommand,
  DeleteObjectCommand,
} from '@aws-sdk/client-s3';
import { getSignedUrl } from '@aws-sdk/s3-request-presigner';

/**
 * Read lazily, never at module load: the module may be imported before the
 * environment is populated, which would freeze an empty bucket name in place.
 */
export function getBucket(): string {
  return process.env.SUPABASE_BUCKET || '';
}

/** How long a presigned upload URL stays valid. */
const UPLOAD_URL_TTL_SECONDS = 120;

let cached: S3Client | null | undefined;

export function isStorageConfigured(): boolean {
  return Boolean(
    process.env.SUPABASE_S3_ENDPOINT &&
      process.env.SUPABASE_S3_ACCESS_KEY_ID &&
      process.env.SUPABASE_S3_SECRET_ACCESS_KEY &&
      process.env.SUPABASE_BUCKET
  );
}

function getClient(): S3Client | null {
  if (cached !== undefined) return cached;
  if (!isStorageConfigured()) {
    console.warn('Supabase storage is not configured (SUPABASE_S3_* / SUPABASE_BUCKET).');
    cached = null;
    return cached;
  }
  cached = new S3Client({
    endpoint: process.env.SUPABASE_S3_ENDPOINT,
    region: process.env.SUPABASE_S3_REGION || 'us-east-1',
    credentials: {
      accessKeyId: process.env.SUPABASE_S3_ACCESS_KEY_ID!,
      secretAccessKey: process.env.SUPABASE_S3_SECRET_ACCESS_KEY!,
    },
    // Supabase serves S3 on a path-style endpoint, not virtual-host style.
    forcePathStyle: true,
  });
  return cached;
}

/** Public URL for an object. Requires the bucket to be marked public. */
export function getPublicUrl(key: string): string | null {
  const base = process.env.SUPABASE_URL;
  const bucket = getBucket();
  if (!base || !bucket) return null;
  return `${base.replace(/\/+$/, '')}/storage/v1/object/public/${bucket}/${key}`;
}

/**
 * Presigned PUT URL so the browser can upload directly. The content type is
 * pinned into the signature, so the client cannot upload something else.
 */
export async function createSignedUpload(
  key: string,
  contentType: string
): Promise<{ url: string; key: string } | null> {
  const client = getClient();
  if (!client) return null;
  try {
    const url = await getSignedUrl(
      client,
      new PutObjectCommand({ Bucket: getBucket(), Key: key, ContentType: contentType }),
      { expiresIn: UPLOAD_URL_TTL_SECONDS }
    );
    return { url, key };
  } catch (e) {
    console.warn(`Supabase presign failed for ${key}: ${(e as Error).message}`);
    return null;
  }
}

/** Removes an object; used when an admin replaces or clears an image. */
export async function removeObject(key: string): Promise<void> {
  const client = getClient();
  if (!client) return;
  try {
    await client.send(new DeleteObjectCommand({ Bucket: getBucket(), Key: key }));
  } catch (e) {
    console.warn(`Supabase remove failed for ${key}: ${(e as Error).message}`);
  }
}
