import 'server-only';
import { periodFromStartTime } from '@/lib/utils';

/**
 * Timetable builders shared by the schedule actions and the dashboards. They work
 * on rows the caller already fetched, so a dashboard does not query the same
 * classes a second time just to build the timetable.
 */

/** Columns to select on `classes` for a student's timetable. */
export const STUDENT_SCHEDULE_SELECT = 'id, courses(name, code), teachers(profiles(full_name)), timetables(id, day_of_week, start_time, room)';

/** Columns to select on `classes` for a teacher's courses and timetable. */
export const TEACHER_CLASSES_SELECT =
  'id, program, branch, semester, section, classroom_id, course_id, courses(id, name, code), timetables(id, day_of_week, start_time, room)';

export const classLabel = (c: any) => `${c?.program || ''} ${c?.branch || ''} ${c?.section || ''}`.trim();

export function buildStudentSchedule(classList: any[], student: { program: string; branch: string; section?: string | null }): any[] {
  const label = `${student.program} ${student.branch} ${student.section || 'A'}`;
  const out: any[] = [];
  for (const cls of classList || []) {
    for (const entry of cls.timetables || []) {
      out.push({
        id: entry.id,
        period: periodFromStartTime(entry.start_time),
        courseCode: cls.courses?.code,
        courseName: cls.courses?.name,
        className: label,
        day: entry.day_of_week,
        room: entry.room || null,
        teacherName: cls.teachers?.profiles?.full_name || 'Unassigned',
      });
    }
  }
  return out;
}

export function buildTeacherSchedule(classes: any[], teacherProfileId: string): any[] {
  const out: any[] = [];
  for (const c of classes || []) {
    for (const t of c.timetables || []) {
      out.push({
        id: t.id,
        day: t.day_of_week,
        period: periodFromStartTime(t.start_time),
        classId: c.id,
        className: classLabel(c),
        class: classLabel(c),
        courseId: c.courses?.code || c.course_id,
        courseName: c.courses?.name,
        courseCode: c.courses?.code,
        room: t.room || null,
        teacherId: teacherProfileId,
      });
    }
  }
  return out;
}
