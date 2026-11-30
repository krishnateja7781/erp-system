'use server';

import { createServerSupabaseClient, createServiceRoleClient } from '@/lib/supabase';
import { revalidatePath } from 'next/cache';
import { redirect } from 'next/navigation';
import type { Profile } from '@/lib/types';
import { getCaller } from '@/lib/auth-guard';
import { createStudentRecord } from '@/lib/accounts';
import { withinRateLimit } from '@/lib/rate-limit';
import { PROGRAMS, BRANCHES } from '@/lib/academic-codes';
import { MIN_PASSWORD_LENGTH } from '@/lib/utils';
import { isMinor, ageOn, AGE_OF_MAJORITY, PRIVACY_NOTICE_VERSION } from '@/lib/privacy/policy';
import { recordConsent } from '@/lib/privacy/consent';
import { publicError } from '@/lib/errors';

// Sign-in lives only in POST /api/auth/login, which enforces the rate limits and
// returns one generic error. Do not add a second sign-in path here.

export async function signOutAction() {
  const supabase = await createServerSupabaseClient();
  await supabase.auth.signOut();
  revalidatePath('/', 'layout');
  redirect('/login');
}

/**
 * Returns the authenticated session + profile. The JWT signature is verified
 * locally with getClaims() (asymmetric signing key), never trusted unverified.
 */
export async function getSession() {
  // Identity from the locally verified JWT (no Supabase Auth round trip); see getCaller.
  const supabase = await createServerSupabaseClient();
  const { data: claimData, error } = await supabase.auth.getClaims();
  const claims: any = claimData?.claims;
  if (error || !claims?.sub) return { data: null, error: error?.message || 'No session found' };
  const user = { id: claims.sub as string, email: (claims.email as string | undefined) ?? null };

  // Every page waits on this call, so all lookups run in ONE parallel batch
  // (the database is ~140 ms away per round trip; these used to run one after another).
  const admin = await createServiceRoleClient();
  const [{ data: profile, error: profileDbError }, { data: std }, { data: emp }, { count: activeBacklogs }] = await Promise.all([
    admin
      .from('profiles')
      .select('id, role, full_name, first_name, last_name, email, phone, dob, id_code, profile_picture_url, notification_enabled, created_at, updated_at')
      .eq('id', user.id)
      .maybeSingle(),
    admin.from('students').select('id, is_hosteler').eq('profile_id', user.id).maybeSingle(),
    admin.from('employees').select('employee_type').eq('profile_id', user.id).maybeSingle(),
    admin
      .from('backlogs')
      .select('id, students!inner(profile_id)', { count: 'exact', head: true })
      .eq('students.profile_id', user.id)
      .eq('status', 'Active'),
  ]);

  if (profileDbError || !profile) {
    return { data: null, error: 'Your account has no profile. Please contact the administrator.' };
  }

  let userType: string | null = null;
  let backlogCount = 0;
  if (profile.role === 'student') {
    userType = std?.is_hosteler ? 'Hosteler' : 'Day Scholar';
    backlogCount = activeBacklogs || 0;
  } else if (profile.role === 'employee') {
    userType = emp?.employee_type || null;
  }

  return {
    data: {
      session: { user: { id: user.id, email: user.email ?? null } },
      profile: { ...profile, avatar_url: profile.profile_picture_url } as Profile & Record<string, any>,
      userType,
      backlogCount,
    },
    error: null,
  };
}

/** The caller's id, display name and role. */
export async function getMyProfile(): Promise<{ uid: string; name: string; role: string } | null> {
  const caller = await getCaller();
  if (!caller) return null;
  return { uid: caller.userId, name: caller.fullName, role: caller.role };
}

/**
 * Super-admin registration.
 * - Bootstrap: allowed without a session ONLY while no super admin exists.
 * - Afterwards: only an existing super admin may create another one.
 */
export async function adminSelfRegister(data: any) {
  if (!process.env.SUPABASE_SERVICE_ROLE_KEY) {
    return { success: false, error: 'Server is missing SUPABASE_SERVICE_ROLE_KEY. Add it to .env.local and restart.' };
  }
  if (!(await withinRateLimit('admin-signup', 5, 3600))) {
    return { success: false, error: 'Too many attempts. Please try again later.' };
  }
  const admin = await createServiceRoleClient();

  const { count: existingAdmins } = await admin
    .from('profiles')
    .select('id', { count: 'exact', head: true })
    .eq('role', 'super_admin');
  if ((existingAdmins || 0) > 0) {
    const caller = await getCaller();
    if (caller?.role !== 'super_admin') {
      return { success: false, error: 'Super admin registration is closed. Ask an existing super admin to create your account.' };
    }
  }

  const email = String(data?.email || '').trim().toLowerCase();
  const password = String(data?.password || '');
  const firstName = String(data?.firstName || '').trim();
  const lastName = String(data?.lastName || '').trim();
  if (data?.privacyAccepted !== true) return { success: false, error: 'Please read and accept the privacy notice.' };
  if (!/^\S+@\S+\.\S+$/.test(email) || password.length < MIN_PASSWORD_LENGTH || !firstName) {
    return { success: false, error: `Name, valid email and a password of at least ${MIN_PASSWORD_LENGTH} characters are required.` };
  }

  const { data: authData, error: authError } = await admin.auth.admin.createUser({
    email, password, email_confirm: true,
    app_metadata: { privacy_notice_version: PRIVACY_NOTICE_VERSION, privacy_accepted_at: new Date().toISOString() },
  });
  if (authError) return { success: false, error: publicError(authError) };
  const userId = authData.user.id;

  const { data: employeeCode, error: seqErr } = await admin.rpc('generate_staff_code', { p_role: 'super_admin', p_join_year: new Date().getFullYear() });
  if (seqErr || typeof employeeCode !== 'string') {
    await admin.auth.admin.deleteUser(userId);
    return { success: false, error: `Database not initialised: ${seqErr?.message || 'generator unavailable'}` };
  }

  const { error: profileError } = await admin.from('profiles').insert({
    id: userId,
    role: 'super_admin',
    full_name: `${firstName} ${lastName}`.trim(),
    first_name: firstName,
    last_name: lastName || null,
    email,
    phone: data.phone || null,
    id_code: employeeCode,
  });
  if (profileError) {
    await admin.auth.admin.deleteUser(userId);
    return { success: false, error: publicError(profileError) };
  }

  const { error: empError } = await admin.from('employees').insert({
    profile_id: userId,
    employee_code: employeeCode,
    employee_type: 'super_admin',
    department: 'Administration',
    designation: 'Super Administrator',
    dob: data.dob || null,
    phone: data.phone || null,
    status: 'Active',
  });
  if (empError) console.error('[adminSelfRegister] employee row failed (non-fatal):', empError.message);
  await recordConsent(userId, 'signup');

  return { success: true, message: 'Super Admin successfully registered!' };
}

/**
 * Public student self-registration. Only identity fields are accepted from the
 * form; academic details (section, semester) is completed by an admin.
 */
export async function studentSelfRegister(data: any): Promise<any> {
  if (!(await withinRateLimit('signup', 5, 3600))) {
    return { success: false, error: 'Too many registrations from this network. Please try again later.' };
  }
  const email = String(data?.email || '').trim();
  if (!/^\S+@\S+\.\S+$/.test(email)) return { success: false, error: 'A valid email is required.' };
  if (String(data?.password || '').length < MIN_PASSWORD_LENGTH) return { success: false, error: `Password must be at least ${MIN_PASSWORD_LENGTH} characters.` };
  if (!String(data?.firstName || '').trim()) return { success: false, error: 'First name is required.' };
  // DPDP Act s.9: under-18s can't consent for themselves, so they can't self-register.
  const age = ageOn(data?.dob);
  if (age === null || age > 100) return { success: false, error: 'Enter a valid date of birth.' };
  if (isMinor(data.dob)) {
    return { success: false, error: `Students under ${AGE_OF_MAJORITY} are registered by the institution office with a parent or guardian's consent.` };
  }
  if (data?.privacyAccepted !== true) return { success: false, error: 'Please read and accept the privacy notice.' };

  if (!PROGRAMS.includes(data?.program) || !(BRANCHES[data.program] || []).includes(data?.branch)) {
    return { success: false, error: 'Please choose a valid program and branch.' };
  }
  const year = parseInt(String(data?.joiningYear ?? ''), 10);
  const thisYear = new Date().getFullYear();
  if (!Number.isInteger(year) || year < thisYear - 10 || year > thisYear) return { success: false, error: 'Invalid year of joining.' };

  // The college ID is always generated (ENG26CS00442); self-registration cannot pick one.
  const result: any = await createStudentRecord({
    firstName: data?.firstName,
    dob: data.dob,
    lastName: data?.lastName,
    email: data?.email,
    password: data?.password,
    gender: data?.gender,
    program: data.program,
    branch: data.branch,
    batch: year,
    semester: 1,
    year: 1,
    status: 'Pending Approval', // an admin verifies and activates self-registered students
  }, { selfRegistered: true, privacyAccepted: true });
  if (!result.success) return result;
  await recordConsent(result.userId, 'signup');
  // The new user's internal id and password never go back to the browser.
  return { success: true, message: result.message, studentId: result.studentId };
}

/**
 * Sets the signed-in user's password (reset link or forced first-login change),
 * then clears `must_change_password` and refreshes the session so the new JWT no
 * longer carries the flag.
 */
export async function changePasswordAction(newPassword: string) {
  const password = String(newPassword || '');
  if (password.length < MIN_PASSWORD_LENGTH) return { success: false, error: `Use at least ${MIN_PASSWORD_LENGTH} characters.` };
  if (password.length > 72) return { success: false, error: 'Use at most 72 characters.' }; // bcrypt limit

  const supabase = await createServerSupabaseClient();
  const { data: claimData } = await supabase.auth.getClaims();
  const userId = claimData?.claims?.sub as string | undefined;
  if (!userId) return { success: false, error: 'Your session has expired. Please log in again.' };

  const { error } = await supabase.auth.updateUser({ password });
  if (error) return { success: false, error: publicError(error) };

  if ((claimData?.claims as any)?.app_metadata?.must_change_password) {
    const admin = await createServiceRoleClient();
    const { error: metaErr } = await admin.auth.admin.updateUserById(userId, { app_metadata: { must_change_password: false } });
    if (metaErr) return { success: false, error: 'Password changed, but your account could not be unlocked. Please contact the administrator.' };
  }
  await supabase.auth.refreshSession();
  revalidatePath('/', 'layout');
  return { success: true, error: null };
}
