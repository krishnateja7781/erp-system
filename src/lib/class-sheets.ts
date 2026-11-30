import 'server-only';
import { AuthError, isUuid, type Caller } from '@/lib/auth-guard';

/**
 * Helpers for loading a class "sheet" (roster + existing marks / attendance) in as
 * few database round trips as possible: the class row is read once, the teacher
 * check is done in memory from that row, and the roster and entries are then
 * fetched in parallel.
 */

export const CLASS_ROW_SELECT = 'id, program, branch, semester, section, course_id, teachers(profile_id)';

export interface RosterStudent { id: string; name: string; collegeId: string; email: string; section?: string | null }

/** A teacher may only open classes assigned to them; other permitted staff may open any. */
export function assertClassRowAccess(caller: Caller, cls: any): void {
  if (caller.role === 'teacher' && cls?.teachers?.profile_id !== caller.userId) {
    throw new AuthError('You are not assigned to this class.');
  }
}

/** Query for the active students of a class's section. */
export function rosterQuery(admin: any, cls: { program: string; branch: string; semester: number; section: string | null }) {
  return admin
    .from('students')
    .select('id, college_id, section, profiles(full_name, email)')
    .eq('program', cls.program)
    .eq('branch', cls.branch)
    .eq('current_semester', cls.semester)
    .eq('section', cls.section || 'A')
    .eq('status', 'Active')
    .order('college_id')
    .limit(1000);
}

export function mapRoster(rows: any[] | null): RosterStudent[] {
  return (rows || []).map((s: any) => ({
    id: s.id,
    name: s.profiles?.full_name || 'Unknown',
    collegeId: s.college_id,
    email: s.profiles?.email || '',
    section: s.section || null,
  }));
}

/** Loads a class row by id (null when the id is invalid or unknown). */
export async function loadClassRow(admin: any, classId: string): Promise<any | null> {
  if (!isUuid(classId)) return null;
  const { data } = await admin.from('classes').select(CLASS_ROW_SELECT).eq('id', classId).maybeSingle();
  return data ?? null;
}
