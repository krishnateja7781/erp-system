import 'server-only';
import { after } from 'next/server';
import { createServiceRoleClient } from '@/lib/supabase';
import { clientIp } from '@/lib/rate-limit';

/**
 * Records who did what to whose personal data (DPDP Rules: logs that let the
 * institution detect, investigate and stop unauthorised access, kept ≥ 1 year).
 *
 * The write runs AFTER the response is sent (Next.js `after()`), so logging adds
 * no database round trip to the user's wait. It never fails the action it
 * describes: problems are reported to the server log.
 */
export interface AccessLogActor {
  userId: string;
  role?: string | null;
}

export async function logAccess(
  actor: AccessLogActor | null,
  action: string,
  target?: { type: string; id: string | null | undefined },
  details?: Record<string, unknown>,
): Promise<void> {
  // Request headers can only be read during the request, so capture the IP now.
  const ip = await clientIp().catch(() => 'unknown');
  const row = {
    actor_id: actor?.userId ?? null,
    actor_role: actor?.role ?? null,
    action: action.slice(0, 80),
    target_type: target?.type?.slice(0, 40) ?? null,
    target_id: target?.id ? String(target.id).slice(0, 80) : null,
    details: details ?? null,
    ip_address: ip === 'unknown' ? null : ip,
  };

  const write = async () => {
    try {
      const admin = await createServiceRoleClient();
      const { error } = await admin.from('access_log').insert(row);
      if (error) console.error('[access-log]', action, error.message);
    } catch (e) {
      console.error('[access-log]', action, e instanceof Error ? e.message : e);
    }
  };

  try {
    after(write);
  } catch {
    // Outside a request scope (e.g. scripts): write inline instead.
    await write();
  }
}
