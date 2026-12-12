'use client';

/**
 * Browser-side image upload.
 *
 * The server mints a short-lived presigned PUT URL; this sends the bytes
 * straight to Supabase Storage. No storage credentials exist in the browser,
 * and the upload is not bound by the request body size limit a route handler
 * would impose.
 */

export interface UploadedImage {
  url: string;
  pathname: string;
}

export async function uploadImage(pathname: string, file: File): Promise<UploadedImage> {
  // The admin session cookie authenticates the request.
  const res = await fetch('/api/admin/upload', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ pathname, contentType: file.type, size: file.size }),
  });

  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data?.error || `Upload could not be prepared (${res.status}).`);
  if (!data?.uploadUrl || !data?.publicUrl) {
    throw new Error('Upload could not be prepared: incomplete response from the server.');
  }

  // Content-Type must match what the URL was signed with, or the PUT is rejected.
  const put = await fetch(data.uploadUrl, {
    method: 'PUT',
    headers: { 'Content-Type': file.type },
    body: file,
  });
  if (!put.ok) {
    throw new Error(`Upload failed (${put.status}). ${(await put.text()).slice(0, 200)}`);
  }

  return { url: data.publicUrl, pathname: data.path };
}
