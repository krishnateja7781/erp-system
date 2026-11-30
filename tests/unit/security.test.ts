import { test } from 'node:test';
import assert from 'node:assert/strict';
import { safeNextPath } from '@/lib/safe-redirect';
import { isHttpUrl, isInternalPath, storagePublicPrefix } from '@/lib/url-safety';
import { publicError } from '@/lib/errors';
import { generateTempPassword } from '@/lib/utils';

const ORIGIN = 'https://erp.example';
const BS = '\\';

test('safeNextPath keeps same-site paths', () => {
  assert.equal(safeNextPath('/student/fees?tab=1#x', ORIGIN), '/student/fees?tab=1#x');
  assert.equal(safeNextPath('/update-password', ORIGIN), '/update-password');
});

test('safeNextPath blocks every off-site form', () => {
  for (const bad of ['//evil.com', `/${BS}evil.com`, `/${BS}${BS}evil.com`, `/${BS}/evil.com`, '/\t/evil.com', 'https://evil.com', 'javascript:alert(1)', '', null, undefined]) {
    assert.equal(safeNextPath(bad as string, ORIGIN), '/', `should block ${JSON.stringify(bad)}`);
  }
});

test('isHttpUrl allows only http(s)', () => {
  assert.ok(isHttpUrl('https://books.google.com/books?id=abc'));
  for (const bad of ['javascript:alert(1)', 'data:text/html,x', 'file:///etc/passwd', 'not a url', '', 42]) {
    assert.equal(isHttpUrl(bad), false, `should reject ${String(bad)}`);
  }
});

test('isInternalPath accepts app paths and rejects other hosts', () => {
  assert.ok(isInternalPath('/student/fees'));
  for (const bad of ['https://evil.com', '//evil.com', `/${BS}evil.com`, 'student/fees', '']) {
    assert.equal(isInternalPath(bad), false, `should reject ${JSON.stringify(bad)}`);
  }
});

test('storagePublicPrefix builds the exact bucket folder URL', () => {
  process.env.NEXT_PUBLIC_SUPABASE_URL = 'https://proj.supabase.co/';
  assert.equal(
    storagePublicPrefix('submissions', 'notes', 'abc'),
    'https://proj.supabase.co/storage/v1/object/public/submissions/notes/abc/',
  );
  // A look-alike host must not match the prefix.
  assert.equal('https://evil.com/storage/v1/object/public/submissions/notes/abc/x.pdf'.startsWith(storagePublicPrefix('submissions', 'notes', 'abc')), false);
});

test('publicError hides database details in production only', () => {
  const env = process.env as Record<string, string | undefined>;
  const prev = env.NODE_ENV;
  try {
    env.NODE_ENV = 'production';
    assert.equal(publicError({ code: '23505', message: 'duplicate key value violates unique constraint "students_email_key"' }), 'This record already exists.');
    assert.equal(publicError({ code: '42P01', message: 'relation "x" does not exist' }), 'Something went wrong. Please try again.');
    // Messages written for users by our SQL functions pass through.
    assert.equal(publicError({ code: 'P0001', message: 'Amount must be greater than zero' }), 'Amount must be greater than zero');
    // App / Auth errors carry no SQLSTATE and pass through.
    assert.equal(publicError({ message: 'Invalid login credentials' }), 'Invalid login credentials');
    env.NODE_ENV = 'development';
    assert.equal(publicError({ code: '23505', message: 'raw detail' }), 'raw detail');
  } finally {
    env.NODE_ENV = prev;
  }
});

test('generateTempPassword is random, long and unambiguous', () => {
  const seen = new Set<string>();
  for (let i = 0; i < 200; i++) {
    const p = generateTempPassword();
    assert.equal(p.length, 12);
    assert.match(p, /^[A-HJ-NP-Za-km-np-z2-9]+$/);
    seen.add(p);
  }
  assert.equal(seen.size, 200);
});
