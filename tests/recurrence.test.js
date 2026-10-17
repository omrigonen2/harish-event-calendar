import test from 'node:test';
import assert from 'node:assert/strict';
import { localDateTime, normalizeRecurrence, expandOccurrences, zonedParts } from '../public/js/recurrence.js';
import { buildEventIcs } from '../src/lib/ics.js';

const zone = 'Asia/Jerusalem';
function series(date, rule, extra = {}) {
  const startAt = localDateTime(date, '18:00', zone);
  return { _id: 'series', startAt, recurrence: normalizeRecurrence(rule, startAt, zone), ...extra };
}
const dates = (event, from = '2026-10-01', to = '2026-12-31') => expandOccurrences(event, {
  from: localDateTime(from, '00:00', zone), to: localDateTime(to, '23:59', zone),
}).map((item) => item.occurrenceDate);

test('daily intervals, inclusive end and exceptions count from the first occurrence', () => {
  const event = series('2026-10-04', { frequency: 'daily', interval: 2, endMode: 'count', count: 4, exceptions: '2026-10-06' });
  assert.deepEqual(dates(event), ['2026-10-04', '2026-10-08', '2026-10-10']);
  assert.deepEqual(dates(event, '2026-10-08'), ['2026-10-08', '2026-10-10']);
  assert.deepEqual(dates(series('2026-10-04', { frequency: 'daily', endMode: 'until', until: '2026-10-06' })),
    ['2026-10-04', '2026-10-05', '2026-10-06']);
});

test('every X weeks supports multiple weekdays and Sunday-based week boundaries', () => {
  const event = series('2026-10-04', { frequency: 'weekly', interval: 2, weekdays: ['0', '3'], endMode: 'count', count: 6 });
  assert.deepEqual(dates(event), ['2026-10-04', '2026-10-07', '2026-10-18', '2026-10-21', '2026-11-01', '2026-11-04']);
  assert.deepEqual(dates(series('2026-10-07', { frequency: 'weekly', interval: 2, weekdays: [0, 3], endMode: 'count', count: 3 })),
    ['2026-10-07', '2026-10-18', '2026-10-21']);
});

test('last Sunday and second Monday of a month use civil calendar arithmetic', () => {
  assert.deepEqual(dates(series('2026-10-25', { frequency: 'monthly', monthlyMode: 'ordinal', weekday: 0, ordinal: -1 })),
    ['2026-10-25', '2026-11-29', '2026-12-27']);
  assert.deepEqual(dates(series('2026-10-12', { frequency: 'monthly', monthlyMode: 'ordinal', weekday: 1, ordinal: 2 })),
    ['2026-10-12', '2026-11-09', '2026-12-14']);
});

test('month day 31 skips shorter months; leap day is retained in leap years', () => {
  assert.deepEqual(dates(series('2026-10-31', { frequency: 'monthly', monthDay: 31 }), '2026-10-01', '2027-03-31'),
    ['2026-10-31', '2026-12-31', '2027-01-31', '2027-03-31']);
  assert.deepEqual(dates(series('2028-01-29', { frequency: 'monthly', monthDay: 29 }), '2028-01-01', '2028-03-31'),
    ['2028-01-29', '2028-02-29', '2028-03-29']);
});

test('monthly intervals and fifth weekday patterns skip absent occurrences', () => {
  assert.deepEqual(dates(series('2026-10-25', { frequency: 'monthly', interval: 2, monthlyMode: 'ordinal', weekday: 0, ordinal: -1 })),
    ['2026-10-25', '2026-12-27']);
  assert.deepEqual(dates(series('2027-01-31', { frequency: 'monthly', monthlyMode: 'ordinal', weekday: 0, ordinal: 5 }), '2027-01-01', '2027-05-31'),
    ['2027-01-31', '2027-05-30']);
});

test('Jerusalem fall DST keeps 18:00 local and an end time on the next day', () => {
  const event = series('2026-10-24', { frequency: 'daily', endMode: 'count', count: 2 }, { endAt: localDateTime('2026-10-25', '20:00', zone) });
  const occurrences = expandOccurrences(event, { from: new Date('2026-10-24'), to: new Date('2026-10-27') });
  assert.deepEqual(occurrences.map((item) => item.startAt.toISOString()), ['2026-10-24T15:00:00.000Z', '2026-10-25T16:00:00.000Z']);
  assert.deepEqual(occurrences.map((item) => zonedParts(item.endAt, zone)), [{ date: '2026-10-25', time: '20:00' }, { date: '2026-10-26', time: '20:00' }]);
});

test('spring DST gaps are rejected for input and skipped without consuming COUNT', () => {
  assert.throws(() => localDateTime('2026-03-27', '02:30', zone), { code: 'INVALID_RECURRENCE' });
  const startAt = localDateTime('2026-03-26', '02:30', zone);
  const event = { startAt, recurrence: normalizeRecurrence({ frequency: 'daily', endMode: 'count', count: 3 }, startAt, zone) };
  assert.deepEqual(dates(event, '2026-03-26', '2026-03-30'), ['2026-03-26', '2026-03-28', '2026-03-29']);
});

test('overlapping multi-day events and nonrecurring legacy events remain visible', () => {
  const startAt = localDateTime('2026-10-01', '18:00', zone);
  assert.deepEqual(dates({ startAt, endAt: localDateTime('2026-10-05', '20:00', zone) }, '2026-10-04', '2026-10-04'), ['2026-10-01']);
  assert.deepEqual(dates({ startAt }, '2026-10-04'), []);
});

test('no-end recurrence jumps to a future window and respects a bounded result limit', () => {
  const event = series('2000-01-01', { frequency: 'daily' });
  assert.equal(dates(event, '2026-10-01', '2026-10-31').length, 31);
  assert.equal(expandOccurrences(event, { from: new Date('2026-10-01'), to: new Date('2026-11-01'), limit: 3 }).length, 3);
});

test('invalid rules, mismatched anchors and malformed ranges fail safely', () => {
  const startAt = localDateTime('2026-10-04', '18:00', zone);
  for (const rule of [{ frequency: 'yearly' }, { frequency: 'daily', interval: 0 }, { frequency: 'daily', interval: 53 },
    { frequency: 'weekly', weekdays: [] }, { frequency: 'weekly', weekdays: [9] }, { frequency: 'weekly', weekdays: [1] },
    { frequency: 'monthly', monthDay: 5 }, { frequency: 'monthly', monthlyMode: 'ordinal', ordinal: 0 },
    { frequency: 'daily', endMode: 'until', until: '2026-02-30' }, { frequency: 'daily', endMode: 'until', until: '2026-10-03' },
    { frequency: 'daily', endMode: 'count', count: 1001 }, { frequency: 'daily', exceptions: 'garbage' }]) {
    assert.throws(() => normalizeRecurrence(rule, startAt, zone), { code: 'INVALID_RECURRENCE' });
  }
  assert.equal(normalizeRecurrence({ frequency: 'none' }, startAt), null);
  assert.throws(() => expandOccurrences({ startAt }, { from: '2026-01-01', to: '2030-01-01' }), { code: 'INVALID_RECURRENCE' });
  assert.throws(() => localDateTime('2026-02-30', '18:00', zone));
});

test('ICS exports the selected instant and uses exclusive all-day end dates', () => {
  const start = localDateTime('2026-10-25', '18:00', zone);
  assert.match(buildEventIcs({ uid: 'one', start, title: 'אירוע' }), /DTSTART:20261025T160000Z/);
  const ics = buildEventIcs({ uid: 'two', start: localDateTime('2026-10-25', '00:00', zone), allDay: true, timezone: zone });
  assert.match(ics, /DTSTART;VALUE=DATE:20261025/);
  assert.match(ics, /DTEND;VALUE=DATE:20261026/);
});
