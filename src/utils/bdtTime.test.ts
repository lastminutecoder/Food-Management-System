import test from 'node:test';
import assert from 'node:assert/strict';
import {
  BDT_TIME_ZONE,
  formatBdtDate,
  formatBdtDateTime,
  formatBdtTime,
  getBdtHourBucket,
} from './bdtTime';

test('BDT timezone formats UTC timestamps in Asia/Dhaka (UTC+06:00) regardless of host timezone', () => {
  assert.equal(BDT_TIME_ZONE, 'Asia/Dhaka');

  // 2027-02-10T06:30:15Z -> 12:30:15 PM BDT
  const utcMorning = '2027-02-10T06:30:15Z';
  assert.equal(formatBdtTime(utcMorning), '12:30:15 PM BDT');
  assert.equal(formatBdtTime(utcMorning, { includeSeconds: false }), '12:30 PM BDT');
  assert.equal(formatBdtDateTime(utcMorning), 'Feb 10, 2027, 12:30:15 PM BDT');
  assert.equal(formatBdtDate(utcMorning), 'Feb 10, 2027');
  assert.equal(getBdtHourBucket(utcMorning), '12:00');

  // Midnight UTC rollover -> 05:00 AM next day in Dhaka (2027-02-10T23:00:00Z -> Feb 11, 2027, 05:00 AM)
  const utcLateNight = '2027-02-10T23:00:00Z';
  assert.equal(formatBdtDate(utcLateNight), 'Feb 11, 2027');
  assert.equal(getBdtHourBucket(utcLateNight), '05:00');

  // Invalid/empty handling
  assert.equal(formatBdtTime(undefined), '—');
  assert.equal(formatBdtDateTime('not-a-date'), '—');
  assert.equal(getBdtHourBucket('invalid'), null);
});
