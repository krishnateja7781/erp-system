import 'server-only';
import { createServiceRoleClient } from '@/lib/supabase';

/**
 * Soft delete for people records. An ERP must keep marks, fees, attendance and
 * receipts after someone leaves, so "removing" a student or staff member
 * deactivates the account instead of deleting it:
 *   - sign-in is blocked (Supabase Auth ban; existing sessions stop refreshing),
 *   - every academic / financial record stays intact,
 *   - setting the status back to Active restores access.
 */

/** Statuses that block signing in. */
export const BLOCKED_STATUSES = ['Inactive', 'Suspended', 'Dropped Out'] as const;

// ~100 years: Supabase Auth has no "forever"; 'none' lifts the ban.
const BAN_FOREVER = '876000h';

export async function setLoginBlocked(profileId: string, blocked: boolean): Promise<string | null> {
  const admin = await createServiceRoleClient();
  const { error } = await admin.auth.admin.updateUserById(profileId, { ban_duration: blocked ? BAN_FOREVER : 'none' });
  if (error) {
    console.error('[setLoginBlocked]', error.message);
    return 'Could not update sign-in access for this account.';
  }
  return null;
}

export function isBlockedStatus(status: unknown): boolean {
  return (BLOCKED_STATUSES as readonly string[]).includes(String(status));
}
