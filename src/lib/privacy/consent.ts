import 'server-only';
import { createServiceRoleClient } from '@/lib/supabase';
import { clientIp } from '@/lib/rate-limit';
import { PRIVACY_NOTICE_VERSION } from '@/lib/privacy/policy';

export type ConsentMethod = 'signup' | 'first_login' | 'notice_update' | 'guardian' | 'withdrawal';

export interface GuardianConsent {
  name: string;
  relation: string;
  contact: string;
  /** How the guardian's identity and consent were verified (e.g. "Signed form + Aadhaar sighted at admission desk"). */
  verificationNote: string;
}

/** Validates guardian details from a form. Returns an error message, or null when valid. */
export function validateGuardian(g: Partial<GuardianConsent> | null | undefined): string | null {
  if (!g) return 'Parent / guardian consent is required for students under 18.';
  if (!String(g.name || '').trim() || String(g.name).length > 120) return "Enter the parent / guardian's name.";
  if (!String(g.relation || '').trim() || String(g.relation).length > 40) return 'Enter their relation to the student.';
  if (!String(g.contact || '').trim() || String(g.contact).length > 120) return "Enter the parent / guardian's phone or email.";
  if (String(g.verificationNote || '').trim().length < 5 || String(g.verificationNote).length > 500) {
    return 'Describe how the guardian and their consent were verified.';
  }
  return null;
}

/**
 * Stores proof of consent (or of its withdrawal) and mirrors the accepted notice
 * version into the user's sign-in token, which the consent gate in src/proxy.ts reads.
 *
 * If the consents table is missing (database/06_privacy.sql not applied yet) the
 * evidence row is reported to the server log and the token is still updated, so
 * users are never locked out by a pending migration.
 */
export async function recordConsent(
  userId: string,
  method: ConsentMethod,
  opts: { granted?: boolean; guardian?: GuardianConsent; recordedBy?: string } = {},
): Promise<string | null> {
  const granted = opts.granted ?? true;
  const admin = await createServiceRoleClient();
  const ip = await clientIp().catch(() => 'unknown');

  const { error: rowErr } = await admin.from('consents').insert({
    user_id: userId,
    notice_version: PRIVACY_NOTICE_VERSION,
    granted,
    method,
    guardian_name: opts.guardian?.name.trim() ?? null,
    guardian_relation: opts.guardian?.relation.trim() ?? null,
    guardian_contact: opts.guardian?.contact.trim() ?? null,
    verification_note: opts.guardian?.verificationNote.trim() ?? null,
    recorded_by: opts.recordedBy ?? null,
    // A guardian's consent is recorded by staff, so the staff member's IP says nothing about the student.
    ip_address: method === 'guardian' || ip === 'unknown' ? null : ip,
  });
  if (rowErr) console.error('[consent] could not store consent evidence (is database/06_privacy.sql applied?):', rowErr.message);

  const { error: metaErr } = await admin.auth.admin.updateUserById(userId, {
    app_metadata: granted
      ? { privacy_notice_version: PRIVACY_NOTICE_VERSION, privacy_accepted_at: new Date().toISOString() }
      : { privacy_notice_version: null, privacy_accepted_at: null },
  });
  if (metaErr) {
    console.error('[consent] could not update sign-in claims:', metaErr.message);
    return 'Your choice could not be saved. Please try again.';
  }
  return null;
}

/** Whether a parent / guardian consent for the current notice is on record for this user. */
export async function hasGuardianConsent(userId: string): Promise<boolean> {
  const admin = await createServiceRoleClient();
  const { count, error } = await admin
    .from('consents')
    .select('id', { count: 'exact', head: true })
    .eq('user_id', userId)
    .eq('method', 'guardian')
    .eq('granted', true)
    .eq('notice_version', PRIVACY_NOTICE_VERSION);
  if (error) return false;
  return (count || 0) > 0;
}
