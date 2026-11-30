import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ageOn, isMinor, defaultRetainUntil, RECORD_RETENTION_YEARS, DATA_INVENTORY, REQUEST_TYPES, AGE_OF_MAJORITY } from '@/lib/privacy/policy';

test('a child under the DPDP Act is anyone under 18, not 13', () => {
  assert.equal(AGE_OF_MAJORITY, 18);
});

test('ageOn counts whole years, birthday-exact', () => {
  assert.equal(ageOn('2008-11-27', '2026-11-26'), 17); // turns 18 tomorrow
  assert.equal(ageOn('2008-11-26', '2026-11-26'), 18); // 18 today
  assert.equal(ageOn('2008-02-29', '2026-02-28'), 17); // leap-day birthday
  assert.equal(ageOn('2008-02-29', '2026-03-01'), 18);
  assert.equal(ageOn('', '2026-11-26'), null);
  assert.equal(ageOn('not-a-date', '2026-11-26'), null);
  assert.equal(ageOn('2030-01-01', '2026-11-26'), null); // future DOB
});

test('isMinor is true only for a valid DOB under 18', () => {
  assert.equal(isMinor('2009-06-01', '2026-11-26'), true);
  assert.equal(isMinor('2000-06-01', '2026-11-26'), false);
  assert.equal(isMinor(null, '2026-11-26'), false); // unknown age is handled by asking the user to confirm
});

test('default retention date is today plus the policy years', () => {
  assert.equal(defaultRetainUntil('2026-11-26'), `${2026 + RECORD_RETENTION_YEARS}-11-26`);
});

test('the notice itemises data with a purpose and retention for every category', () => {
  assert.ok(DATA_INVENTORY.length >= 5);
  for (const c of DATA_INVENTORY) {
    assert.ok(c.items.length > 0 && c.purpose.length > 10 && c.retention.length > 5 && c.whoSees.length > 3, c.id);
  }
  const ids = REQUEST_TYPES.map((r) => r.id).sort();
  assert.deepEqual(ids, ['access', 'correction', 'erasure', 'grievance', 'withdraw_consent']);
});
