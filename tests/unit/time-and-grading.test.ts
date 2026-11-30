import { test } from 'node:test';
import assert from 'node:assert/strict';
import { institutionNow, periodToTimes, periodFromStartTime, PERIOD_SLOTS, INSTITUTION_TZ } from '@/lib/utils';
import { computeTotal, gradeForTotal, calculateCGPA, MARK_LIMITS } from '@/lib/grading';

test('default institution timezone is India', () => {
  assert.equal(INSTITUTION_TZ, process.env.NEXT_PUBLIC_INSTITUTION_TZ || 'Asia/Kolkata');
});

test('institutionNow uses IST, not UTC (the 00:00–05:30 gap)', { skip: INSTITUTION_TZ !== 'Asia/Kolkata' }, () => {
  // 20:00 UTC on 1 Jan is 01:30 IST on 2 Jan: UTC-based code would say "1 Jan".
  const now = institutionNow(new Date('2026-01-01T20:00:00Z'));
  assert.equal(now.date, '2026-01-02');
  assert.equal(now.time, '01:30:00');
  assert.equal(now.minutes, 90);
  assert.equal(now.dayName, 'Friday');

  // 04:30 UTC = 10:00 IST: an exam starting at 10:00 has started.
  const exam = institutionNow(new Date('2026-03-10T04:30:00Z'));
  assert.equal(exam.time, '10:00:00');
});

test('period times round-trip', () => {
  for (const p of Object.keys(PERIOD_SLOTS).map(Number)) {
    assert.equal(periodFromStartTime(periodToTimes(p).start), p);
  }
  assert.deepEqual(periodToTimes(1), { start: '09:00:00', end: '10:00:00' });
});

test('computeTotal follows the IA/IA/Others/SEE weighting', () => {
  assert.equal(computeTotal({ ia1: MARK_LIMITS.ia1, ia2: MARK_LIMITS.ia2, other: MARK_LIMITS.other, see: MARK_LIMITS.see }), 100);
  assert.equal(computeTotal({ ia1: 20, ia2: 20, other: 10, see: 50 }), 50);
  assert.equal(computeTotal({}), 0);
});

test('gradeForTotal boundaries', () => {
  const cases: [number, string][] = [[100, 'O'], [90, 'O'], [89, 'A+'], [80, 'A+'], [70, 'A'], [60, 'B+'], [55, 'B'], [50, 'C+'], [45, 'C'], [40, 'P'], [39, 'F'], [0, 'F']];
  for (const [total, grade] of cases) assert.equal(gradeForTotal(total), grade, `total ${total}`);
});

test('calculateCGPA is credit-weighted and ignores ungraded rows', () => {
  assert.equal(calculateCGPA([{ grade: 'O', credits: 4 }, { grade: 'B', credits: 2 }]), Math.round(((10 * 4 + 6 * 2) / 6) * 100) / 100);
  assert.equal(calculateCGPA([{ grade: null, credits: 4 }, { grade: 'A', credits: 0 }]), null);
  assert.equal(calculateCGPA([{ grade: 'F', credits: 3 }]), 0);
});
