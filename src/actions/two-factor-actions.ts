'use server';

/**
 * Two-factor sign-in (authenticator app / TOTP, built into Supabase Auth).
 *
 * Enrolment and code checks happen in the browser through Supabase Auth itself.
 * The server keeps one flag in the sign-in token, `app_metadata.mfa_enabled`,
 * which the proxy and getCaller() read to require the second step: an account
 * with 2FA on cannot use the app until its session is upgraded to AAL2.
 * The flag is always recomputed from Supabase's own factor list, never taken
 * from the browser.
 */

import { createServerSupabaseClient, createServiceRoleClient } from '@/lib/supabase';
import { authorize, isUuid } from '@/lib/auth-guard';
import { logAccess } from '@/lib/access-log';
import { publicError } from '@/lib/errors';
import type { ActionResult } from '@/lib/types';

async function verifiedTotpCount(userId: string): Promise<number | null> {
  const admin = await createServiceRoleClient();
  const { data, error } = await admin.auth.admin.mfa.listFactors({ userId });
  if (error) return null;
  return (data?.factors || []).filter((f: any) => f.factor_type === 'totp' && f.status === 'verified').length;
}

/**
 * Call after turning 2FA on or off in the browser: re-reads the account's factors
 * from Supabase, stores the result in the sign-in token and refreshes the session.
 */
export async function syncTwoFactorStatus(): Promise<{ success: boolean; enabled?: boolean; error?: string }> {
  const supabase = await createServerSupabaseClient();
  const { data } = await supabase.auth.getClaims();
  const claims: any = data?.claims;
  if (!claims?.sub) return { success: false, error: 'Your session has expired. Please sign in again.' };

  const count = await verifiedTotpCount(claims.sub);
  if (count === null) return { success: false, error: 'Could not check two-factor status. Please try again.' };
  const enabled = count > 0;

  const admin = await createServiceRoleClient();
  const { error } = await admin.auth.admin.updateUserById(claims.sub, { app_metadata: { mfa_enabled: enabled } });
  if (error) return { success: false, error: publicError(error) };
  await supabase.auth.refreshSession();
  await logAccess({ userId: claims.sub, role: claims.app_metadata?.role }, enabled ? 'security.2fa_enabled' : 'security.2fa_disabled');
  return { success: true, enabled };
}

/**
 * Recovery for a user who lost their authenticator: removes their 2FA so they can
 * sign in with the password alone (and set 2FA up again). Super admins only; logged.
 */
export async function resetTwoFactorFor(identifier: string): Promise<ActionResult> {
  const auth = await authorize('super_admin');
  if (!auth.ok) return { success: false, error: auth.error };
  const ident = String(identifier || '').trim();
  if (!ident) return { success: false, error: 'Enter the person’s college / staff ID or email.' };

  const admin = await createServiceRoleClient();
  const safe = ident.replace(/[",()%*\\]/g, '');
  const { data: person } = isUuid(safe)
    ? await admin.from('profiles').select('id, full_name').eq('id', safe).maybeSingle()
    : await admin.from('profiles').select('id, full_name').or(`id_code.eq."${String(safe).toUpperCase()}",email.eq."${String(safe).toLowerCase()}"`).limit(1).maybeSingle();
  if (!person) return { success: false, error: 'No account with that ID or email.' };
  if (person.id === auth.caller.userId) return { success: false, error: 'Use Settings to change your own two-factor sign-in.' };

  const { data, error } = await admin.auth.admin.mfa.listFactors({ userId: person.id });
  if (error) return { success: false, error: publicError(error) };
  for (const f of data?.factors || []) {
    const { error: delErr } = await admin.auth.admin.mfa.deleteFactor({ id: f.id, userId: person.id });
    if (delErr) return { success: false, error: publicError(delErr) };
  }
  await admin.auth.admin.updateUserById(person.id, { app_metadata: { mfa_enabled: false } });
  await logAccess(auth.caller, 'security.2fa_reset', { type: 'profile', id: person.id });
  return { success: true, message: `Two-factor sign-in removed for ${person.full_name}. They can sign in with their password and set it up again.` };
}
