'use server';

/**
 * Data-protection actions (DPDP Act 2023 / DPDP Rules 2025):
 *  - the consent screen every user passes before using the app,
 *  - the user's rights: download my data, correction, erasure, withdrawal, grievances,
 *  - the privacy desk where the privacy officer (super admin) answers requests,
 *    records guardian consent for under-18 students and reviews the access log.
 *
 * Consent-screen and request actions read the session directly instead of using
 * getCaller(), because getCaller() refuses users who have not yet accepted the
 * current notice and those users must still be able to accept, ask or complain.
 */

import { revalidatePath } from 'next/cache';
import { createServerSupabaseClient, createServiceRoleClient } from '@/lib/supabase';
import { authorize, isUuid } from '@/lib/auth-guard';
import { fetchAllRows } from '@/lib/db';
import { publicError } from '@/lib/errors';
import { withinRateLimit } from '@/lib/rate-limit';
import { logAccess } from '@/lib/access-log';
import { setLoginBlocked } from '@/lib/account-status';
import { recordConsent, hasGuardianConsent, validateGuardian, type GuardianConsent } from '@/lib/privacy/consent';
import {
  PRIVACY_NOTICE_VERSION, REQUEST_TYPES, REQUEST_MAX_DAYS, PROCESSORS, DATA_INVENTORY,
  isMinor, ageOn, type RequestType,
} from '@/lib/privacy/policy';
import { todayInInstitution } from '@/lib/utils';
import type { ActionResult } from '@/lib/types';

const PRIVACY_ADMINS = ['super_admin'] as const;

const SETTINGS_PATH: Record<string, string> = {
  super_admin: '/admin/settings', teacher: '/teacher/settings', student: '/student/settings', employee: '/employee/settings',
};
const settingsPathFor = (role?: string | null) => SETTINGS_PATH[role || ''] || '/';
const MIGRATION_HINT = 'Privacy records are not set up yet. Ask the administrator to run database/06_privacy.sql.';

interface SessionUser {
  userId: string;
  email: string | null;
  role: string | null;
  meta: Record<string, any>;
}

/** The signed-in user from the verified JWT, without the consent check getCaller() applies. */
async function sessionUser(): Promise<SessionUser | null> {
  const supabase = await createServerSupabaseClient();
  const { data, error } = await supabase.auth.getClaims();
  const claims: any = data?.claims;
  if (error || !claims?.sub) return null;
  const meta = claims.app_metadata || {};
  return { userId: claims.sub, email: claims.email ?? null, role: meta.role ?? null, meta };
}

async function dobOf(userId: string): Promise<string | null> {
  const admin = await createServiceRoleClient();
  const [{ data: profile }, { data: student }] = await Promise.all([
    admin.from('profiles').select('dob').eq('id', userId).maybeSingle(),
    admin.from('students').select('dob').eq('profile_id', userId).maybeSingle(),
  ]);
  return (student as any)?.dob || (profile as any)?.dob || null;
}

// ── Consent screen ───────────────────────────────────────────────────────────

export interface ConsentScreenState {
  noticeVersion: string;
  alreadyAccepted: boolean;
  /** Under 18 by the DOB on record. */
  isMinor: boolean;
  /** No DOB on record: the user must confirm they are 18 or older. */
  needsAgeConfirmation: boolean;
  guardianConsentOnRecord: boolean;
}

export async function getConsentScreenState(): Promise<ConsentScreenState | null> {
  const user = await sessionUser();
  if (!user) return null;
  const dob = await dobOf(user.userId);
  const minor = isMinor(dob);
  return {
    noticeVersion: PRIVACY_NOTICE_VERSION,
    alreadyAccepted: user.meta.privacy_notice_version === PRIVACY_NOTICE_VERSION,
    isMinor: minor,
    needsAgeConfirmation: ageOn(dob) === null,
    guardianConsentOnRecord: minor ? await hasGuardianConsent(user.userId) : false,
  };
}

/**
 * Accept the current privacy notice. Under-18 users cannot consent for themselves
 * (Act s.9): their parent / guardian's consent must already be on record.
 */
export async function acceptPrivacyNotice(input: { understood: boolean; ageConfirmed?: boolean }): Promise<ActionResult> {
  const user = await sessionUser();
  if (!user) return { success: false, error: 'Your session has expired. Please sign in again.' };
  if (input?.understood !== true) return { success: false, error: 'Please confirm you have read the privacy notice.' };

  const dob = await dobOf(user.userId);
  if (isMinor(dob)) {
    if (!(await hasGuardianConsent(user.userId))) {
      return { success: false, error: 'You are under 18, so a parent or guardian must give consent. Please ask them to contact the institution office.' };
    }
  } else if (ageOn(dob) === null && input.ageConfirmed !== true) {
    return { success: false, error: 'Please confirm that you are 18 or older.' };
  }

  const method = user.meta.privacy_notice_version ? 'notice_update' : 'first_login';
  const err = await recordConsent(user.userId, method);
  if (err) return { success: false, error: err };
  await logAccess({ userId: user.userId, role: user.role }, 'consent.accepted', { type: 'profile', id: user.userId }, { notice_version: PRIVACY_NOTICE_VERSION });

  // New token now carries the accepted version, so the consent gate lets the user through.
  const supabase = await createServerSupabaseClient();
  await supabase.auth.refreshSession();
  revalidatePath('/', 'layout');
  return { success: true };
}

// ── The user's own privacy centre ────────────────────────────────────────────

export interface MyDataRequest {
  id: string;
  type: RequestType;
  details: string;
  status: 'Open' | 'In Progress' | 'Completed' | 'Rejected';
  response: string | null;
  createdAt: string;
  dueAt: string;
  resolvedAt: string | null;
}

export interface MyPrivacyStatus {
  noticeVersion: string;
  acceptedVersion: string | null;
  acceptedAt: string | null;
  requests: MyDataRequest[];
  requestsAvailable: boolean;
}

function mapRequest(r: any): MyDataRequest {
  return {
    id: r.id, type: r.request_type, details: r.details, status: r.status, response: r.response ?? null,
    createdAt: r.created_at, dueAt: r.due_at, resolvedAt: r.resolved_at ?? null,
  };
}

export async function getMyPrivacyStatus(): Promise<MyPrivacyStatus | null> {
  const user = await sessionUser();
  if (!user) return null;
  const admin = await createServiceRoleClient();
  const { data, error } = await admin
    .from('data_requests')
    .select('*')
    .eq('user_id', user.userId)
    .order('created_at', { ascending: false })
    .limit(50);
  return {
    noticeVersion: PRIVACY_NOTICE_VERSION,
    acceptedVersion: user.meta.privacy_notice_version ?? null,
    acceptedAt: user.meta.privacy_accepted_at ?? null,
    requests: (data || []).map(mapRequest),
    requestsAvailable: !error,
  };
}

/** Correction, erasure, consent withdrawal, data summary or a complaint. One open request per type. */
export async function submitDataRequest(type: RequestType, details: string): Promise<ActionResult> {
  const user = await sessionUser();
  if (!user) return { success: false, error: 'Your session has expired. Please sign in again.' };
  if (!REQUEST_TYPES.some((t) => t.id === type)) return { success: false, error: 'Choose what you would like us to do.' };
  const text = String(details || '').trim();
  if ((type === 'correction' || type === 'grievance') && text.length < 10) {
    return { success: false, error: type === 'correction' ? 'Tell us what is wrong and what it should be.' : 'Please describe your complaint.' };
  }
  if (text.length > 4000) return { success: false, error: 'Please keep it under 4000 characters.' };
  if (!(await withinRateLimit('privacy-request', 10, 24 * 3600, user.userId))) {
    return { success: false, error: 'You have sent several requests today. Please wait for a reply.' };
  }

  const admin = await createServiceRoleClient();
  const { error } = await admin.from('data_requests').insert({ user_id: user.userId, request_type: type, details: text });
  if (error) {
    if (error.code === '23505') return { success: false, error: 'You already have an open request of this kind. We will reply to it soon.' };
    if (error.code === '42P01') return { success: false, error: MIGRATION_HINT };
    return { success: false, error: publicError(error) };
  }
  await logAccess({ userId: user.userId, role: user.role }, 'privacy_request.created', { type: 'profile', id: user.userId }, { request_type: type });

  // Tell the privacy officer(s) in-app.
  const { data: officers } = await admin.from('profiles').select('id').eq('role', 'super_admin').limit(20);
  if (officers?.length) {
    await admin.from('notifications').insert(officers.map((o: any) => ({
      user_id: o.id,
      title: 'New privacy request',
      message: `${REQUEST_TYPES.find((t) => t.id === type)?.label}. Reply within ${REQUEST_MAX_DAYS} days at the latest.`,
      type: 'task',
      link: '/admin/privacy',
    })));
  }
  return { success: true, message: 'Request sent. We aim to reply within 30 days.' };
}

/**
 * Everything the app holds about the caller, plus who it is shared with
 * (Act s.11: summary of personal data and the processors it was shared with).
 */
export async function exportMyData(): Promise<{ success: boolean; fileName?: string; json?: string; error?: string }> {
  const user = await sessionUser();
  if (!user) return { success: false, error: 'Your session has expired. Please sign in again.' };
  if (!(await withinRateLimit('privacy-export', 5, 3600, user.userId))) {
    return { success: false, error: 'You can download your data a few times an hour. Please try again later.' };
  }
  const admin = await createServiceRoleClient();
  const uid = user.userId;

  const [{ data: profile }, { data: student }, { data: teacher }, { data: employee }] = await Promise.all([
    admin.from('profiles').select('id, role, full_name, first_name, last_name, email, phone, dob, id_code, profile_picture_url, notification_enabled, created_at, updated_at').eq('id', uid).maybeSingle(),
    admin.from('students').select('*').eq('profile_id', uid).maybeSingle(),
    admin.from('teachers').select('*').eq('profile_id', uid).maybeSingle(),
    admin.from('employees').select('*').eq('profile_id', uid).maybeSingle(),
  ]);
  const sid = (student as any)?.id as string | undefined;

  const safe = async <T,>(p: PromiseLike<{ data: T | null; error: any }>): Promise<T | null> => {
    const { data, error } = await p;
    return error ? null : data;
  };

  const studentData = sid ? {
    marks: await safe(admin.from('marks').select('ia1, ia2, other, see, total, grade, updated_at, classes(semester, academic_year, courses(code, name, credits))').eq('student_id', sid)),
    attendance: await fetchAllRows(() => admin.from('attendance').select('date, period, status, classes(courses(code, name))').eq('student_id', sid).order('date')).catch(() => null),
    backlogs: await safe(admin.from('backlogs').select('semester, fail_count, status, cleared_grade, first_failed_at, cleared_at, courses(code, name)').eq('student_id', sid)),
    fees: await safe(admin.from('fees').select('fee_type, study_year, total_amount, paid_amount, balance, status, fee_payments(amount, payment_date, payment_method, transaction_id, receipt_no)').eq('student_id', sid)),
    hostel: await safe(admin.from('hostel_allocations').select('status, from_date, to_date, hostel_rooms(room_number, hostels(name))').eq('student_id', sid)),
    hostelComplaints: await safe(admin.from('hostel_complaints').select('description, status, created_at').eq('student_id', sid)),
    resume: await safe(admin.from('resumes').select('template_id, show_photo, data, updated_at').eq('student_id', sid).maybeSingle()),
  } : null;

  const shared = {
    libraryLoans: await safe(admin.from('book_issues').select('issued_at, due_date, returned_at, status, fine_amount, books(title)').eq('borrower_id', uid)),
    classroomPosts: await safe(admin.from('classroom_posts').select('content, created_at, classrooms(name)').eq('author_id', uid).limit(5000)),
    classroomSubmissions: await safe(admin.from('classroom_submissions').select('content, file_name, file_url, status, marks_obtained, submitted_at, classroom_assignments(title)').eq('student_id', uid).limit(5000)),
    notifications: await safe(admin.from('notifications').select('title, message, type, is_read, created_at').eq('user_id', uid).order('created_at', { ascending: false }).limit(500)),
    signIns: await safe(admin.from('login_events').select('ip_address, user_agent, created_at').eq('user_id', uid).order('created_at', { ascending: false }).limit(500)),
    consents: await safe(admin.from('consents').select('notice_version, granted, method, guardian_name, guardian_relation, created_at').eq('user_id', uid).order('created_at')),
    privacyRequests: await safe(admin.from('data_requests').select('request_type, details, status, response, created_at, resolved_at').eq('user_id', uid).order('created_at')),
  };

  const exportDoc = {
    exportedAt: new Date().toISOString(),
    privacyNoticeVersion: PRIVACY_NOTICE_VERSION,
    note: 'Personal data held about you by this institution, as required by the Digital Personal Data Protection Act, 2023. Keep this file safe: it contains your personal information.',
    sharedWith: PROCESSORS,
    whatWeHoldAndWhy: DATA_INVENTORY.filter((c) => !profile?.role || c.appliesTo.includes(profile.role)).map(({ name, items, purpose, retention }) => ({ name, items, purpose, retention })),
    account: profile,
    studentRecord: student,
    staffRecord: teacher || employee || null,
    academicAndFinancial: studentData,
    activity: shared,
  };

  await logAccess({ userId: uid, role: user.role }, 'personal_data.exported_by_self', { type: 'profile', id: uid });
  const stamp = todayInInstitution();
  return { success: true, fileName: `my-data-${(profile as any)?.id_code || 'export'}-${stamp}.json`, json: JSON.stringify(exportDoc, null, 2) };
}

// ── Privacy desk (privacy officer / super admin) ─────────────────────────────

export interface DeskRequest extends MyDataRequest {
  userId: string;
  userName: string;
  userCode: string | null;
  userEmail: string | null;
  userRole: string | null;
  accountErased: boolean;
}

export async function listDataRequests(filter: 'open' | 'all' = 'open'): Promise<{ success: boolean; data?: DeskRequest[]; error?: string }> {
  const auth = await authorize(...PRIVACY_ADMINS);
  if (!auth.ok) return { success: false, error: auth.error };
  const admin = await createServiceRoleClient();
  let q = admin.from('data_requests').select('*').order('due_at', { ascending: true }).limit(500);
  if (filter === 'open') q = q.in('status', ['Open', 'In Progress']);
  const { data, error } = await q;
  if (error) return { success: false, error: error.code === '42P01' ? MIGRATION_HINT : publicError(error) };

  const ids = Array.from(new Set((data || []).map((r: any) => r.user_id)));
  const { data: people } = ids.length
    ? await admin.from('profiles').select('id, full_name, id_code, email, role, erased_at').in('id', ids)
    : { data: [] as any[] };
  const byId = new Map((people || []).map((p: any) => [p.id, p]));
  return {
    success: true,
    data: (data || []).map((r: any) => {
      const p: any = byId.get(r.user_id) || {};
      return {
        ...mapRequest(r), userId: r.user_id, userName: p.full_name || 'Account deleted', userCode: p.id_code ?? null,
        userEmail: p.email ?? null, userRole: p.role ?? null, accountErased: !!p.erased_at || !p.id,
      };
    }),
  };
}

export async function respondToDataRequest(requestId: string, status: 'In Progress' | 'Completed' | 'Rejected', response: string): Promise<ActionResult> {
  const auth = await authorize(...PRIVACY_ADMINS);
  if (!auth.ok) return { success: false, error: auth.error };
  if (!isUuid(requestId)) return { success: false, error: 'Invalid request.' };
  if (!['In Progress', 'Completed', 'Rejected'].includes(status)) return { success: false, error: 'Invalid status.' };
  const text = String(response || '').trim();
  if (status !== 'In Progress' && text.length < 5) return { success: false, error: 'Write the reply the user will see.' };
  if (text.length > 4000) return { success: false, error: 'Keep the reply under 4000 characters.' };

  const admin = await createServiceRoleClient();
  const { data: req, error } = await admin
    .from('data_requests')
    .update({ status, response: text || null, handled_by: auth.caller.userId })
    .eq('id', requestId)
    .select('user_id, request_type')
    .maybeSingle();
  if (error) return { success: false, error: publicError(error) };
  if (!req) return { success: false, error: 'Request not found.' };

  await logAccess(auth.caller, 'privacy_request.updated', { type: 'data_request', id: requestId }, { status });
  if (status !== 'In Progress') {
    const { data: who } = await admin.from('profiles').select('role').eq('id', req.user_id).maybeSingle();
    await admin.from('notifications').insert({
      user_id: req.user_id, title: 'Reply to your privacy request', type: 'info', link: settingsPathFor(who?.role),
      message: `Your request (${REQUEST_TYPES.find((t) => t.id === req.request_type)?.label}) is ${status.toLowerCase()}. See Settings → Privacy & your data.`,
    });
  }
  revalidatePath('/admin/privacy');
  return { success: true, message: 'Request updated.' };
}

/**
 * Erasure on request or consent withdrawal: blocks sign-in, deletes personal data
 * no law requires keeping, and schedules the remaining records for deletion on
 * `retainUntil` (done by daily maintenance).
 */
export async function eraseAccountData(requestId: string, retainUntil: string, reply: string): Promise<ActionResult> {
  const auth = await authorize(...PRIVACY_ADMINS);
  if (!auth.ok) return { success: false, error: auth.error };
  if (!isUuid(requestId)) return { success: false, error: 'Invalid request.' };
  if (!/^\d{4}-\d{2}-\d{2}$/.test(retainUntil) || retainUntil < todayInInstitution()) {
    return { success: false, error: 'Choose a retention date that is today or later.' };
  }
  const admin = await createServiceRoleClient();
  const { data: req } = await admin.from('data_requests').select('user_id, request_type, status').eq('id', requestId).maybeSingle();
  if (!req) return { success: false, error: 'Request not found.' };
  if (!['erasure', 'withdraw_consent'].includes(req.request_type)) return { success: false, error: 'Only erasure or withdrawal requests lead to erasure.' };
  if (!['Open', 'In Progress'].includes(req.status)) return { success: false, error: 'This request is already closed.' };
  if (req.user_id === auth.caller.userId) return { success: false, error: 'You cannot erase your own account from the desk.' };

  const blockErr = await setLoginBlocked(req.user_id, true);
  if (blockErr) return { success: false, error: blockErr };
  const { error } = await admin.rpc('erase_personal_data', { p_profile_id: req.user_id, p_retain_until: retainUntil, p_actor: auth.caller.userId });
  if (error) return { success: false, error: publicError(error) };

  await recordConsent(req.user_id, 'withdrawal', { granted: false, recordedBy: auth.caller.userId });
  const text = String(reply || '').trim() || `Your account has been closed and personal data we are not required to keep has been deleted. Academic and fee records will be deleted on ${retainUntil}, when the legal retention period ends.`;
  await admin.from('data_requests').update({ status: 'Completed', response: text, handled_by: auth.caller.userId }).eq('id', requestId);
  revalidatePath('/admin/privacy');
  return { success: true, message: `Personal data erased. Remaining records will be deleted on ${retainUntil}.` };
}

/** Records a parent / guardian's verifiable consent for a student under 18 (Act s.9). */
export async function recordGuardianConsentForStudent(collegeId: string, guardian: GuardianConsent): Promise<ActionResult> {
  const auth = await authorize(...PRIVACY_ADMINS, 'emp:student_staff_management');
  if (!auth.ok) return { success: false, error: auth.error };
  const code = String(collegeId || '').trim().toUpperCase();
  if (!/^[A-Z0-9]{4,20}$/.test(code)) return { success: false, error: 'Enter the student’s college ID.' };
  const invalid = validateGuardian(guardian);
  if (invalid) return { success: false, error: invalid };

  const admin = await createServiceRoleClient();
  const { data: student } = await admin.from('students').select('profile_id, dob, profiles(full_name, dob)').eq('college_id', code).maybeSingle();
  if (!student) return { success: false, error: 'No student with that college ID.' };
  const dob = (student as any).dob || (student as any).profiles?.dob;
  if (!isMinor(dob)) return { success: false, error: 'This student is 18 or older (or has no date of birth on record) and consents for themselves.' };

  const err = await recordConsent(student.profile_id, 'guardian', { guardian, recordedBy: auth.caller.userId });
  if (err) return { success: false, error: err };
  await logAccess(auth.caller, 'consent.guardian_recorded', { type: 'profile', id: student.profile_id }, { college_id: code });
  return { success: true, message: `Guardian consent recorded for ${(student as any).profiles?.full_name || code}.` };
}

export interface AccessLogEntry {
  id: number;
  at: string;
  actorId: string | null;
  actorName: string | null;
  actorRole: string | null;
  action: string;
  targetType: string | null;
  targetId: string | null;
  details: any;
  ip: string | null;
}

export async function getAccessLog(filters: { userId?: string; action?: string } = {}): Promise<{ success: boolean; data?: AccessLogEntry[]; error?: string }> {
  const auth = await authorize(...PRIVACY_ADMINS);
  if (!auth.ok) return { success: false, error: auth.error };
  const admin = await createServiceRoleClient();
  let q = admin.from('access_log').select('*').order('created_at', { ascending: false }).limit(300);
  if (filters.userId && isUuid(filters.userId)) q = q.or(`actor_id.eq.${filters.userId},target_id.eq.${filters.userId}`);
  if (filters.action && /^[a-z_.]{1,80}$/.test(filters.action)) q = q.like('action', `${filters.action}%`);
  const { data, error } = await q;
  if (error) return { success: false, error: error.code === '42P01' ? MIGRATION_HINT : publicError(error) };

  const ids = Array.from(new Set((data || []).map((r: any) => r.actor_id).filter(Boolean)));
  const { data: people } = ids.length ? await admin.from('profiles').select('id, full_name').in('id', ids) : { data: [] as any[] };
  const names = new Map((people || []).map((p: any) => [p.id, p.full_name]));
  await logAccess(auth.caller, 'access_log.viewed');
  return {
    success: true,
    data: (data || []).map((r: any) => ({
      id: r.id, at: r.created_at, actorId: r.actor_id, actorName: names.get(r.actor_id) ?? null, actorRole: r.actor_role,
      action: r.action, targetType: r.target_type, targetId: r.target_id, details: r.details, ip: r.ip_address,
    })),
  };
}

/**
 * Breach readiness: every active user's name, email and phone as CSV, so the
 * privacy officer can notify everyone from an ordinary mailbox even if the app is
 * down (Rules: notify affected users without delay). The download is logged.
 */
export async function exportBreachContactList(): Promise<{ success: boolean; csv?: string; fileName?: string; count?: number; error?: string }> {
  const auth = await authorize(...PRIVACY_ADMINS);
  if (!auth.ok) return { success: false, error: auth.error };
  const admin = await createServiceRoleClient();
  const rows = await fetchAllRows(() =>
    admin.from('profiles').select('full_name, email, phone, role, id_code, erased_at').order('role').order('full_name'),
  ).catch(() => fetchAllRows(() => admin.from('profiles').select('full_name, email, phone, role, id_code').order('role').order('full_name')));
  const live = (rows as any[]).filter((r) => !r.erased_at);
  const cell = (v: unknown) => {
    const s = String(v ?? '');
    // Quote, and neutralise spreadsheet formulas (=, +, -, @) in user-controlled text.
    return `"${(/^[=+\-@]/.test(s) ? `'${s}` : s).replace(/"/g, '""')}"`;
  };
  const csv = '﻿' + ['Name,Email,Phone,Role,ID', ...live.map((r) => [r.full_name, r.email, r.phone, r.role, r.id_code].map(cell).join(','))].join('\r\n');
  await logAccess(auth.caller, 'breach.contact_list_exported', undefined, { count: live.length });
  return { success: true, csv, count: live.length, fileName: `contact-list-${todayInInstitution()}.csv` };
}

/**
 * Makes every account except the caller's choose a new password at its next
 * sign-in. For a suspected password leak, or to retire weak passwords issued by
 * older versions of the app. Takes effect within an hour (when sessions refresh)
 * and immediately on the next sign-in.
 */
export async function requirePasswordChangeForAll(): Promise<ActionResult & { count?: number }> {
  const auth = await authorize(...PRIVACY_ADMINS);
  if (!auth.ok) return { success: false, error: auth.error };
  const admin = await createServiceRoleClient();
  const { data, error } = await admin.rpc('require_password_change', { p_except: auth.caller.userId });
  if (error) return { success: false, error: publicError(error) };
  const count = Number(data) || 0;
  await logAccess(auth.caller, 'security.password_change_required', undefined, { accounts: count });
  return { success: true, count, message: `${count} account${count === 1 ? '' : 's'} must set a new password at next sign-in.` };
}
