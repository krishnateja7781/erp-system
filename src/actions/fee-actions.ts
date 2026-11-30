'use server';

import { createServiceRoleClient } from '@/lib/supabase';
import { authorize, requireRole, requireStudentAccess, isUuid } from '@/lib/auth-guard';
import { fetchAllRows } from '@/lib/db';
import type { ActionResult } from '@/lib/types';
import { publicError } from '@/lib/errors';
import { logAccess } from '@/lib/access-log';
import { PROGRAMS } from '@/lib/academic-codes';

const FEE_STAFF = ['emp:fee_management'] as const;

export interface Transaction {
  /** Receipt number (RCP…) when available. */
  id: string;
  receiptNo?: string | null;
  transactionId?: string | null;
  amount: number;
  date: string;
  category: string;
  studyYear?: number;
  method?: string | null;
  status?: 'Success' | 'Failed' | 'Pending Confirmation';
}

export interface FeeRecord {
  studentName?: string;
  year?: string;
  collegeFees: { total: number; paid: number; balance: number };
  hostelFees: { total: number; paid: number; balance: number };
  transactions: Transaction[];
}

export async function getStudentsForFeeFiltering(filters: { program?: string; branch?: string; year?: string | number; section?: string }): Promise<any[]> {
  await requireRole(...FEE_STAFF);
  const admin = await createServiceRoleClient();
  const data = await fetchAllRows(() => {
    let q = admin.from('students').select('id, college_id, is_hosteler, status, profiles!inner(full_name)').order('college_id');
    if (filters?.program) q = q.eq('program', filters.program);
    if (filters?.branch) q = q.eq('branch', filters.branch);
    if (filters?.year) q = q.eq('current_year', parseInt(String(filters.year), 10));
    if (filters?.section && filters.section !== 'all') q = q.eq('section', filters.section);
    return q;
  });
  return data.map((s: any) => ({
    id: s.id,
    collegeId: s.college_id,
    name: s.profiles?.full_name,
    type: s.is_hosteler ? 'Hosteler' : 'Day Scholar',
    status: s.status,
  }));
}

/** Accepts either students.id or the student's profile id. */
export async function getStudentFeeDetails(studentId: string): Promise<{ success: boolean; data?: FeeRecord; error?: string }> {
  try {
    const { studentId: sid, caller, profileId } = await requireStudentAccess(studentId, [...FEE_STAFF]);
    if (caller.userId !== profileId) await logAccess(caller, 'student_fees.viewed', { type: 'profile', id: profileId });
    const admin = await createServiceRoleClient();
    const [{ data: fees, error }, { data: student }] = await Promise.all([
      admin
        .from('fees')
        .select('fee_type, total_amount, paid_amount, study_year, fee_payments(id, receipt_no, transaction_id, amount, payment_date, payment_method)')
        .eq('student_id', sid),
      admin.from('students').select('current_year, profiles(full_name)').eq('id', sid).maybeSingle(),
    ]);
    if (error) return { success: false, error: publicError(error) };

    const college = { total: 0, paid: 0, balance: 0 };
    const hostel = { total: 0, paid: 0, balance: 0 };
    const transactions: Transaction[] = [];

    for (const f of (fees || []) as any[]) {
      const bucket = f.fee_type === 'hostel' ? hostel : college;
      bucket.total += Number(f.total_amount) || 0;
      bucket.paid += Number(f.paid_amount) || 0;
      for (const p of f.fee_payments || []) {
        transactions.push({
          id: p.receipt_no || p.transaction_id || p.id,
          receiptNo: p.receipt_no || null,
          transactionId: p.transaction_id || null,
          amount: Number(p.amount) || 0,
          date: p.payment_date,
          category: f.fee_type === 'hostel' ? 'Hostel' : 'College',
          studyYear: f.study_year,
          method: p.payment_method || null,
          status: 'Success',
        });
      }
    }
    college.balance = college.total - college.paid;
    hostel.balance = hostel.total - hostel.paid;
    transactions.sort((a, b) => (b.date || '').localeCompare(a.date || ''));

    return {
      success: true,
      data: {
        studentName: (student as any)?.profiles?.full_name || undefined,
        year: student?.current_year ? String(student.current_year) : undefined,
        collegeFees: college,
        hostelFees: hostel,
        transactions,
      },
    };
  } catch (e: any) {
    return { success: false, error: e.message };
  }
}

/**
 * Records a payment atomically in the database (`record_fee_payment`):
 * the fee row is created/locked, the payment inserted and totals updated in a
 * single transaction — safe under thousands of concurrent payments, and a
 * repeated transaction id is rejected instead of double-counting.
 */
export async function recordAdminPayment(payload: {
  studentId: string;
  amount: number | string;
  /** Year of study (1..6); defaults to the student's current year. */
  year?: string | number;
  transactionId?: string;
  transactionDate?: string;
  category: 'College' | 'Hostel' | string;
  method?: string;
}): Promise<ActionResult> {
  const auth = await authorize(...FEE_STAFF, 'emp:hostel_management');
  if (!auth.ok) return { success: false, error: auth.error };

  const feeType = payload.category === 'Hostel' ? 'hostel' : 'college';
  if (feeType === 'college' && auth.caller.role === 'employee' && auth.caller.employeeType !== 'fee_management') {
    return { success: false, error: 'Only the fee department can record college fee payments.' };
  }
  const amount = Number(payload.amount);
  if (!isUuid(payload.studentId)) return { success: false, error: 'Invalid student.' };
  if (!Number.isFinite(amount) || amount <= 0) return { success: false, error: 'Amount must be greater than zero.' };

  const admin = await createServiceRoleClient();
  const { data, error } = await admin.rpc('record_fee_payment', {
    p_student_id: payload.studentId,
    p_fee_type: feeType,
    p_study_year: Number(payload.year) || null,
    p_amount: amount,
    p_method: payload.method || 'Offline',
    p_transaction_id: payload.transactionId?.trim() || null,
    p_payment_date: payload.transactionDate || null,
    p_recorded_by: auth.caller.userId,
  });
  if (error) {
    if (error.code === '23505') return { success: false, error: 'This transaction ID has already been recorded.' };
    return { success: false, error: publicError(error) };
  }
  await logAccess(auth.caller, 'fee_payment.recorded', { type: 'student', id: payload.studentId }, { amount, fee_type: feeType });
  return { success: true, message: 'Payment successfully recorded.', data };
}

// ── Fee amounts (fee_structures) ─────────────────────────────────────────────
//
// The most specific row wins for each student: program + year of study, then
// program only, then year only, then the institution-wide row (both blank).

export interface FeeStructureRow {
  id: string;
  program: string | null;
  feeType: 'college' | 'hostel';
  studyYear: number | null;
  amount: number;
}

/** Fee department manages both; hostel staff may also manage hostel amounts. */
async function authorizeFeeAmounts(feeType?: string) {
  const auth = await authorize(...FEE_STAFF, 'emp:hostel_management');
  if (!auth.ok) return auth;
  const c = auth.caller;
  if (feeType === 'college' && c.role === 'employee' && c.employeeType !== 'fee_management') {
    return { ok: false as const, error: 'Only the fee department can set college fees.' };
  }
  return auth;
}

export async function getFeeStructures(): Promise<{ success: boolean; data?: FeeStructureRow[]; error?: string }> {
  const auth = await authorizeFeeAmounts();
  if (!auth.ok) return { success: false, error: auth.error };
  const admin = await createServiceRoleClient();
  const { data, error } = await admin.from('fee_structures').select('id, program, fee_type, study_year, amount').order('fee_type').order('program', { nullsFirst: true }).order('study_year', { nullsFirst: true });
  if (error) return { success: false, error: publicError(error) };
  return {
    success: true,
    data: (data || []).map((r: any) => ({ id: r.id, program: r.program, feeType: r.fee_type, studyYear: r.study_year, amount: Number(r.amount) })),
  };
}

/**
 * Creates or updates the amount for one (program, fee type, year of study) slot,
 * then bills students who have no fee demand yet for their current year.
 * Bills already issued keep their amount.
 */
export async function saveFeeStructure(input: { program: string | null; feeType: 'college' | 'hostel'; studyYear: number | null; amount: number }): Promise<ActionResult> {
  const feeType = input?.feeType;
  if (feeType !== 'college' && feeType !== 'hostel') return { success: false, error: 'Choose college or hostel.' };
  const auth = await authorizeFeeAmounts(feeType);
  if (!auth.ok) return { success: false, error: auth.error };

  const program = input.program ? String(input.program) : null;
  if (program && !PROGRAMS.includes(program)) return { success: false, error: 'Unknown program.' };
  const studyYear = input.studyYear == null || input.studyYear === ('' as any) ? null : Number(input.studyYear);
  if (studyYear !== null && (!Number.isInteger(studyYear) || studyYear < 1 || studyYear > 6)) return { success: false, error: 'Year of study must be 1 to 6.' };
  const amount = Number(input.amount);
  if (!Number.isFinite(amount) || amount < 0 || amount > 10_000_000) return { success: false, error: 'Enter an amount between ₹0 and ₹1,00,00,000.' };

  const admin = await createServiceRoleClient();
  let existing = admin.from('fee_structures').select('id').eq('fee_type', feeType);
  existing = program ? existing.eq('program', program) : existing.is('program', null);
  existing = studyYear !== null ? existing.eq('study_year', studyYear) : existing.is('study_year', null);
  const { data: row } = await existing.maybeSingle();

  const { error } = row
    ? await admin.from('fee_structures').update({ amount }).eq('id', row.id)
    : await admin.from('fee_structures').insert({ program, fee_type: feeType, study_year: studyYear, amount });
  if (error) return { success: false, error: error.code === '23505' ? 'An amount for this program and year already exists.' : publicError(error) };

  const { data: billed } = await admin.rpc('generate_fee_demands', { p_student_ids: null });
  await logAccess(auth.caller, 'fee_structure.saved', { type: 'fee_structure', id: row?.id ?? null }, { program, fee_type: feeType, study_year: studyYear, amount });
  const newBills = Number(billed) || 0;
  return { success: true, message: newBills > 0 ? `Saved. ${newBills} student${newBills === 1 ? '' : 's'} billed with the new amount.` : 'Saved. Existing bills keep their amount.' };
}

export async function deleteFeeStructure(id: string): Promise<ActionResult> {
  if (!isUuid(id)) return { success: false, error: 'Invalid row.' };
  const admin = await createServiceRoleClient();
  const { data: row } = await admin.from('fee_structures').select('fee_type').eq('id', id).maybeSingle();
  if (!row) return { success: false, error: 'Already removed.' };
  const auth = await authorizeFeeAmounts(row.fee_type);
  if (!auth.ok) return { success: false, error: auth.error };
  const { error } = await admin.from('fee_structures').delete().eq('id', id);
  if (error) return { success: false, error: publicError(error) };
  await logAccess(auth.caller, 'fee_structure.deleted', { type: 'fee_structure', id });
  return { success: true, message: 'Removed. Bills already issued are not changed.' };
}
