
import { clsx, type ClassValue } from "clsx"
import { twMerge } from "tailwind-merge"

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs))
}

export function getInitials(name: string | null | undefined): string {
  if (!name) return '?';
  const nameParts = name.trim().split(' ');
  if (nameParts.length === 1 && name.length > 0) {
    return name.substring(0, Math.min(2, name.length)).toUpperCase();
  }
  if (nameParts.length > 1 && nameParts[0] && nameParts[nameParts.length - 1]) {
    return (nameParts[0][0] + (nameParts[nameParts.length - 1][0] || '')).toUpperCase();
  }
  return name.substring(0, Math.min(2, name.length)).toUpperCase();
};

export function formatDate(dateString: string | undefined | null, options?: Intl.DateTimeFormatOptions): string {
  if (!dateString) return "N/A";
  try {
    const defaultOptions: Intl.DateTimeFormatOptions = {
      year: 'numeric', month: 'short', day: 'numeric',
    };
    const date = new Date(dateString);
    if (isNaN(date.getTime())) {
      return "Invalid Date";
    }
    return date.toLocaleDateString('en-US', options || defaultOptions);
  } catch (e) {
    console.error(`Invalid date string for formatDate: ${dateString}`, e);
    return "Invalid Date";
  }
}

/**
 * Random temporary password for admin-created accounts (12 chars, ~70 bits).
 * Never derived from personal data: name + DOB passwords are guessable by anyone
 * who knows the person. Accounts created with one must change it on first login.
 */
export function generateTempPassword(length = 12): string {
  // No look-alike characters (0/O, 1/l/I) so it can be read out or copied by hand.
  const alphabet = 'ABCDEFGHJKMNPQRSTUVWXYZabcdefghjkmnpqrstuvwxyz23456789';
  const bytes = new Uint32Array(length);
  globalThis.crypto.getRandomValues(bytes);
  return Array.from(bytes, (b) => alphabet[b % alphabet.length]).join('');
}

/**
 * Random 128-bit hex id. Unlike crypto.randomUUID(), getRandomValues also works
 * on plain-HTTP pages (e.g. the app opened by LAN IP before it has a domain).
 */
export function randomId(): string {
  const bytes = new Uint8Array(16);
  globalThis.crypto.getRandomValues(bytes);
  return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
}

/** Minimum length for any password a user sets (NIST SP 800-63B). */
export const MIN_PASSWORD_LENGTH = 8;

// Period Schedule definitions (assuming standard generic hours)
export const PERIOD_SLOTS: Record<number, { title: string, start: [number, number], end: [number, number] }> = {
  1: { title: "09:00 AM - 10:00 AM", start: [9, 0], end: [10, 0] },
  2: { title: "10:00 AM - 11:00 AM", start: [10, 0], end: [11, 0] },
  3: { title: "11:00 AM - 12:00 PM", start: [11, 0], end: [12, 0] },
  4: { title: "12:00 PM - 01:00 PM", start: [12, 0], end: [13, 0] },
  5: { title: "01:00 PM - 02:00 PM", start: [13, 0], end: [14, 0] },
  6: { title: "02:00 PM - 03:00 PM", start: [14, 0], end: [15, 0] },
};

export function isPeriodActive(targetDateStr: string, periodNumber: number): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(targetDateStr)) return false;
  const now = institutionNow();

  // ISO dates compare correctly as strings.
  if (targetDateStr > now.date) return false; // future: never
  if (targetDateStr < now.date) return true;  // past: back-filling is allowed

  // Today: open once the period has started (5-minute early buffer, e.g. 8:55 for 9:00).
  const slot = PERIOD_SLOTS[periodNumber];
  if (!slot) return false;
  return now.minutes >= slot.start[0] * 60 + slot.start[1] - 5;
}

const pad2 = (n: number) => String(n).padStart(2, '0');

/** Period number → "HH:MM:SS" start/end strings stored in timetables. */
export function periodToTimes(period: number): { start: string; end: string } {
  const slot = PERIOD_SLOTS[period];
  const [sh, sm] = slot ? slot.start : [8 + period, 0];
  const [eh, em] = slot ? slot.end : [9 + period, 0];
  return { start: `${pad2(sh)}:${pad2(sm)}:00`, end: `${pad2(eh)}:${pad2(em)}:00` };
}

/** "HH:MM[:SS]" start time stored in timetables → period number (inverse of periodToTimes). */
export function periodFromStartTime(startTime: string | null | undefined): number {
  if (!startTime) return 1;
  const [h, m] = startTime.split(':').map((x) => parseInt(x, 10));
  for (const [p, slot] of Object.entries(PERIOD_SLOTS)) {
    if (slot.start[0] === h && slot.start[1] === (m || 0)) return Number(p);
  }
  return Math.max(1, (h || 9) - 8);
}

const WEEK_DAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

/**
 * The institution's timezone. Every "today", "now" and weekday in the app is
 * taken here — never from the server clock (usually UTC on a host) or from
 * `toISOString()` (always UTC). In India, UTC is still "yesterday" until 05:30,
 * so UTC-based dates mark attendance on the wrong day and flip exam status
 * 5.5 hours late.
 */
export const INSTITUTION_TZ = process.env.NEXT_PUBLIC_INSTITUTION_TZ || 'Asia/Kolkata';

export interface InstitutionNow {
  /** YYYY-MM-DD */
  date: string;
  /** HH:MM:SS (24h), comparable with Postgres `time` strings */
  time: string;
  /** Minutes since midnight */
  minutes: number;
  /** Monday … Sunday */
  dayName: string;
}

const tzFormatter = new Intl.DateTimeFormat('en-US', {
  timeZone: INSTITUTION_TZ,
  year: 'numeric', month: '2-digit', day: '2-digit',
  hour: '2-digit', minute: '2-digit', second: '2-digit',
  weekday: 'long', hourCycle: 'h23',
});

/** Current date/time in the institution's timezone (or at `at`). */
export function institutionNow(at: Date = new Date()): InstitutionNow {
  const parts: Record<string, string> = {};
  for (const p of tzFormatter.formatToParts(at)) parts[p.type] = p.value;
  const hour = parts.hour === '24' ? '00' : parts.hour;
  return {
    date: `${parts.year}-${parts.month}-${parts.day}`,
    time: `${hour}:${parts.minute}:${parts.second}`,
    minutes: Number(hour) * 60 + Number(parts.minute),
    dayName: parts.weekday,
  };
}

/** Today's date (YYYY-MM-DD) in the institution's timezone. */
export function todayInInstitution(): string {
  return institutionNow().date;
}

/** Weekday name in the institution's timezone, offset in days from today (0 = today, 1 = tomorrow). */
export function todayDayName(offsetDays = 0): string {
  if (offsetDays === 0) return institutionNow().dayName;
  const idx = WEEK_DAYS.indexOf(institutionNow().dayName);
  return WEEK_DAYS[(((idx + offsetDays) % 7) + 7) % 7];
}
