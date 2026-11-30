/**
 * URLs that users type in are stored and later rendered as links, so they are
 * checked on the server before saving.
 */

/** An absolute http(s) URL (blocks javascript:, data:, file: and similar). */
export function isHttpUrl(value: unknown): value is string {
  if (typeof value !== 'string' || value.length > 2048) return false;
  try {
    const u = new URL(value);
    return u.protocol === 'https:' || u.protocol === 'http:';
  } catch {
    return false;
  }
}

/** An in-app path such as "/student/fees" (never another site, never "//host" or "/\\host"). */
export function isInternalPath(value: unknown): value is string {
  if (typeof value !== 'string' || !value.startsWith('/') || value.length > 512) return false;
  try {
    const base = 'https://internal.invalid';
    return new URL(value, base).origin === base;
  } catch {
    return false;
  }
}

/**
 * Public URL prefix of a file in this project's Supabase Storage bucket, e.g.
 * https://<project>.supabase.co/storage/v1/object/public/submissions/notes/<classroom>/
 * Files must be in that exact place, so a saved link can never point elsewhere.
 */
export function storagePublicPrefix(bucket: string, ...folders: string[]): string {
  const origin = new URL(process.env.NEXT_PUBLIC_SUPABASE_URL || 'http://invalid').origin;
  return `${origin}/storage/v1/object/public/${bucket}/${folders.map(encodeURIComponent).join('/')}/`;
}
