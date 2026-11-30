import 'server-only';
import { headers } from 'next/headers';
import { createServiceRoleClient } from '@/lib/supabase';

/**
 * Client IP for rate limiting.
 *
 * The LEFTMOST x-forwarded-for entry is whatever the client chose to send, so a
 * bot can put a new fake IP there on every request and dodge per-IP limits. Use
 * x-real-ip (set by Vercel / nginx from the TCP connection) and otherwise the
 * RIGHTMOST x-forwarded-for entry, which the nearest proxy appended itself.
 */
export async function clientIp(): Promise<string> {
  const h = await headers();
  const realIp = h.get('x-real-ip')?.trim();
  if (realIp) return realIp;
  const hops = (h.get('x-forwarded-for') || '').split(',').map((s) => s.trim()).filter(Boolean);
  return hops.at(-1) || 'unknown';
}

/**
 * Fixed-window limiter backed by the `hit_rate_limit` SQL function (atomic across
 * all server instances). Fails OPEN if the database call itself errors, so an
 * outage of this check never locks everyone out.
 */
export async function withinRateLimit(bucket: string, limit: number, windowSeconds: number, subject?: string): Promise<boolean> {
  try {
    const key = `${bucket}:${subject ?? await clientIp()}`;
    const admin = await createServiceRoleClient();
    const { data, error } = await admin.rpc('hit_rate_limit', { p_key: key, p_limit: limit, p_window_seconds: windowSeconds });
    if (error) return true;
    return data !== false;
  } catch {
    return true;
  }
}
