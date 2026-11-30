/**
 * Privacy notice and data-protection rules for India's Digital Personal Data
 * Protection Act, 2023 (DPDP Act) and the DPDP Rules, 2025.
 *
 * This module is the single source of truth for what the app collects and why.
 * The public notice (/privacy), the consent screen, the "download my data"
 * export and the admin privacy desk all read from it, so they can't drift apart.
 *
 * Bump PRIVACY_NOTICE_VERSION whenever the notice changes materially: every user
 * is then shown the new notice and asked to accept it again on their next visit.
 *
 * Not legal advice: have the institution's counsel review the text and the
 * retention periods before go-live.
 */
import { todayInInstitution } from '@/lib/utils';

export const PRIVACY_NOTICE_VERSION = '2026-11-26';

/** DPDP Act s.2(f): a "child" is anyone under 18 (not 13). */
export const AGE_OF_MAJORITY = 18;

/** Internal target for answering requests; the Rules' ceiling is 90 days. */
export const REQUEST_TARGET_DAYS = 30;
export const REQUEST_MAX_DAYS = 90;

/** Breach reports to the Data Protection Board are due within 72 hours of becoming aware. */
export const BREACH_REPORT_HOURS = 72;

const orDefault = (value: string | undefined, fallback: string) => (value || '').trim() || fallback;

/**
 * Published contact for privacy questions, requests and grievances (Act s.8(9)).
 * Each variable is read literally: Next.js only inlines NEXT_PUBLIC_* values into
 * browser code when written out in full, never via process.env[key].
 */
export const PRIVACY_CONTACT = {
  institution: orDefault(process.env.NEXT_PUBLIC_INSTITUTION_NAME, 'The Institution'),
  officerName: orDefault(process.env.NEXT_PUBLIC_PRIVACY_OFFICER_NAME, 'Data Protection Officer'),
  officerEmail: orDefault(process.env.NEXT_PUBLIC_PRIVACY_OFFICER_EMAIL, ''),
  officerPhone: orDefault(process.env.NEXT_PUBLIC_PRIVACY_OFFICER_PHONE, ''),
  postalAddress: orDefault(process.env.NEXT_PUBLIC_PRIVACY_OFFICER_ADDRESS, ''),
};

/** Default years legally required records are kept after an erasure request (institution policy; confirm with counsel). */
export const RECORD_RETENTION_YEARS = Math.max(1, Number(process.env.NEXT_PUBLIC_RECORD_RETENTION_YEARS) || 8);

export interface DataCategory {
  id: string;
  name: string;
  items: string[];
  purpose: string;
  whoSees: string;
  retention: string;
  /** Who it applies to. */
  appliesTo: ('student' | 'teacher' | 'employee' | 'super_admin')[];
}

/** Itemised list of personal data processed, why, who sees it, and for how long (Rules: itemised notice). */
export const DATA_INVENTORY: DataCategory[] = [
  {
    id: 'identity',
    name: 'Identity and contact',
    items: ['Full name', 'College / staff ID', 'Email address', 'Phone number', 'Date of birth', 'Gender', 'Profile photo (optional)'],
    purpose: 'To create your account, identify you on records such as hall tickets and receipts, and contact you about your studies or work.',
    whoSees: 'You; staff of the department that needs it (admissions, exams, fees, hostel, library).',
    retention: 'While you are enrolled or employed, then as long as the law requires the institution to keep your records.',
    appliesTo: ['student', 'teacher', 'employee', 'super_admin'],
  },
  {
    id: 'student_profile',
    name: 'Student profile',
    items: ['Program, branch, section, year and semester', 'Address', 'Blood group (optional)', 'Parent / guardian name and phone', 'Hosteler or day scholar'],
    purpose: 'To place you in the right classes, reach your guardian in an emergency, and run hostel allocation.',
    whoSees: 'You; academic and student-affairs staff; hostel staff for hostel residents.',
    retention: 'Address, blood group and guardian details: deleted on an erasure request. The rest: as academic records.',
    appliesTo: ['student'],
  },
  {
    id: 'academic',
    name: 'Academic records',
    items: ['Attendance', 'Internal and semester-end marks, grades and CGPA', 'Backlogs and re-examination results', 'Exam eligibility and hall tickets', 'Promotions'],
    purpose: 'To teach, assess and certify you, and to issue transcripts and certificates.',
    whoSees: 'You; your teachers (for the classes they teach); the exam department; administrators.',
    retention: 'Kept as long as the law and regulators require academic records to be kept.',
    appliesTo: ['student'],
  },
  {
    id: 'financial',
    name: 'Fees and payments',
    items: ['Fee demands and balances', 'Payment amounts, dates, methods and transaction / receipt numbers'],
    purpose: 'To bill fees, record payments and issue receipts.',
    whoSees: 'You; the fee department (and hostel staff for hostel fees); administrators.',
    retention: 'Kept for the period tax and accounting laws require.',
    appliesTo: ['student'],
  },
  {
    id: 'campus',
    name: 'Hostel and library',
    items: ['Room allocation history', 'Hostel complaints you file', 'Books borrowed, due dates and fines'],
    purpose: 'To run hostel accommodation and the library.',
    whoSees: 'You; hostel staff; library staff.',
    retention: 'While you are enrolled, then with your other records.',
    appliesTo: ['student', 'teacher'],
  },
  {
    id: 'classroom',
    name: 'Classroom and resume',
    items: ['Posts and comments', 'Assignment submissions and files', 'Grades on assignments', 'Resume content you save'],
    purpose: 'To run online classrooms and let you build a resume.',
    whoSees: 'Classroom posts: members of that classroom. Submissions: you and the classroom teacher. Resume: only you.',
    retention: 'Posts and resume: deleted on an erasure request. Graded submissions: kept with academic records.',
    appliesTo: ['student', 'teacher'],
  },
  {
    id: 'staff',
    name: 'Staff records',
    items: ['Staff ID, department and designation', 'Date of joining', 'Qualifications and specialisation', 'Office location', 'Classes assigned and marks entered'],
    purpose: 'To manage employment, teaching assignments and accountability for records you change.',
    whoSees: 'You; staff administrators.',
    retention: 'While employed, then as employment and education laws require.',
    appliesTo: ['teacher', 'employee', 'super_admin'],
  },
  {
    id: 'security',
    name: 'Security and access logs',
    items: ['Sign-in times, IP address and browser', 'A log of who viewed or changed personal data, and when', 'Change history of marks, fees and student records'],
    purpose: 'To keep your data safe, detect and investigate unauthorised access, and prove who changed a record.',
    whoSees: 'Administrators, only when investigating a problem.',
    retention: 'At least one year, as the DPDP Rules require; sign-in logs about 13 months, access logs 2 years.',
    appliesTo: ['student', 'teacher', 'employee', 'super_admin'],
  },
  {
    id: 'consent',
    name: 'Consent and requests',
    items: ['Which version of this notice you accepted, when, and how', 'A parent / guardian’s consent for students under 18', 'Requests and complaints you send us, and our replies'],
    purpose: 'To prove consent was given and to answer your requests.',
    whoSees: 'You; the privacy officer and administrators.',
    retention: 'Kept as evidence, even after your account is erased.',
    appliesTo: ['student', 'teacher', 'employee', 'super_admin'],
  },
];

/** Services that process personal data on the institution's behalf (Act s.8(2)). */
export const PROCESSORS: { name: string; role: string; data: string }[] = [
  { name: 'Database, sign-in and file storage provider', role: 'Hosts the database, sign-in and uploaded files', data: 'All data listed in this notice' },
  { name: 'Email delivery (through the sign-in provider)', role: 'Sends password-reset and sign-in emails', data: 'Email address' },
  { name: 'Google Books', role: 'Library catalogue search by staff', data: 'Search words only; no personal data' },
  { name: 'Google Docs Viewer', role: 'Previews classroom notes uploaded by teachers', data: 'Teaching material files; never student submissions' },
];

/** What we never do (relevant to children's data, Act s.9(3)). */
export const NEVER_DONE = [
  'No advertising of any kind, and no targeted advertising to anyone.',
  'No tracking or behavioural monitoring for profiling; no analytics or advertising trackers in the app.',
  'No selling or renting of personal data.',
];

export type RequestType = 'access' | 'correction' | 'erasure' | 'withdraw_consent' | 'grievance';

export const REQUEST_TYPES: { id: RequestType; label: string; help: string }[] = [
  { id: 'access', label: 'Get a summary of my data', help: 'A summary of the personal data we hold about you and who it was shared with. You can also download it yourself right away.' },
  { id: 'correction', label: 'Correct or update my data', help: 'Tell us what is wrong and what it should be.' },
  { id: 'erasure', label: 'Erase my data', help: 'Your account is closed and personal data no law requires us to keep is deleted. Academic and fee records are kept only for the period the law requires, then deleted.' },
  { id: 'withdraw_consent', label: 'Withdraw my consent', help: 'Withdrawing is as easy as giving consent. Because the app is how the institution runs your studies or work, withdrawal closes your account; required records are kept as described above.' },
  { id: 'grievance', label: 'Raise a complaint', help: 'Anything about how your data is handled. We reply within 30 days (never more than 90).' },
];

/** Whole years of age on a given date (YYYY-MM-DD). Null when the DOB is missing or invalid. */
export function ageOn(dob: string | null | undefined, onDate: string = todayInInstitution()): number | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(dob || ''));
  const t = /^(\d{4})-(\d{2})-(\d{2})$/.exec(onDate);
  if (!m || !t) return null;
  const [by, bm, bd] = [Number(m[1]), Number(m[2]), Number(m[3])];
  const [ty, tm, td] = [Number(t[1]), Number(t[2]), Number(t[3])];
  if (by < 1900 || bm < 1 || bm > 12 || bd < 1 || bd > 31) return null;
  let age = ty - by;
  if (tm < bm || (tm === bm && td < bd)) age -= 1;
  return age < 0 ? null : age;
}

/** True only when a valid DOB shows the person is under 18 today. */
export function isMinor(dob: string | null | undefined, onDate?: string): boolean {
  const age = ageOn(dob, onDate);
  return age !== null && age < AGE_OF_MAJORITY;
}

/** Default "keep legally required records until" date for an erasure. */
export function defaultRetainUntil(fromDate: string = todayInInstitution()): string {
  const [y, m, d] = fromDate.split('-').map(Number);
  return `${y + RECORD_RETENTION_YEARS}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
}
