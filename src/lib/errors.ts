import 'server-only';

/**
 * Turns a Supabase / Postgres error into a message that is safe to show a user.
 *
 * Raw database errors name tables, columns and constraints ("duplicate key value
 * violates unique constraint students_email_key"), which maps the schema for an
 * attacker. In production those are logged here and replaced by a plain message.
 * Kept as-is everywhere:
 *   - messages from our own SQL functions (`raise exception` → SQLSTATE P0001),
 *     which are written for users;
 *   - Supabase Auth and app errors, which carry no SQLSTATE.
 * In development every message passes through unchanged, for debugging.
 */
export function publicError(err: { message?: string; code?: string } | null | undefined, fallback = 'Something went wrong. Please try again.'): string {
  const message = err?.message || fallback;
  if (process.env.NODE_ENV !== 'production') return message;

  const code = err?.code || '';
  const isSqlState = /^[0-9A-Z]{5}$/.test(code);
  const isPostgrest = code.startsWith('PGRST');
  if ((!isSqlState && !isPostgrest) || code === 'P0001') return message;

  console.error(`[db error ${code}]`, message);
  switch (code) {
    case '23505': return 'This record already exists.';
    case '23503': return 'This refers to a record that does not exist, or is still in use elsewhere.';
    case '23502':
    case '23514':
    case '22P02':
    case '22007':
    case '22008': return 'Some of the values entered are missing or invalid.';
    case '42501': return 'You are not allowed to do this.';
    default: return fallback;
  }
}
