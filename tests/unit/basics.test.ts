import test from 'node:test';
import assert from 'node:assert/strict';
import { formatKr, formatNumber, parseAmount, toInput } from '../../src/core/money.ts';
import { addMonths, formatDate, isISO, nextWithDay, nthDay, relative, weekday } from '../../src/core/dates.ts';
import { bankDayOnOrAfter, bankDayOnOrBefore, easterSunday, holidayName, isBankDay } from '../../src/core/bankdays.ts';
import { periodOf, periodRange } from '../../src/core/period.ts';
import { termDates } from '../../src/core/recurrence.ts';

test('amounts are read the way Swedes and banks write them', () => {
  const ok: [string, number][] = [['749', 74900], ['749 kr', 74900], ['749:-', 74900], ['1 234,50', 123450], ['1.234,50', 123450], ['1,234.50', 123450], ['1.234', 123400], ['1234.5', 123450],
    ['-120,00', -12000], ['\u2212120', -12000], ['120,00-', -12000], ['12 345 678', 1234567800], ['0,5', 50], ['1\u00a0200 SEK', 120000], ['+500', 50000], ['99:50', 9950], ['1234,5000', 123450]];
  for (const [s, v] of ok) assert.equal(parseAmount(s), v, s);
  for (const s of ['', 'hej', '12a', '--5', '1,2345', 'kr']) assert.equal(parseAmount(s), null, s);
});

test('amounts are written with thin noise only', () => {
  assert.equal(formatNumber(843200), '8\u00a0432');
  assert.equal(formatNumber(74950), '749,50');
  assert.equal(formatKr(-5), '\u22120,05\u00a0kr');
  assert.equal(formatNumber(0), '0');
  assert.equal(toInput(123450), '1234,50');
  for (const v of [0, 5, 99, 100, 74950, -123456]) assert.equal(parseAmount(toInput(v)), v);
});

test('dates clamp, compare and read well', () => {
  assert.equal(addMonths('2026-01-31', 1), '2026-02-28');
  assert.equal(addMonths('2028-01-31', 1), '2028-02-29');
  assert.equal(addMonths('2026-01-15', -1), '2025-12-15');
  assert.equal(addMonths('2026-01-15', -13), '2024-12-15');
  assert.equal(weekday('2026-12-25'), 5);
  assert.equal(formatDate('2026-12-30', '2026-12-25'), 'ons 30 dec');
  assert.equal(formatDate('2027-01-04', '2026-12-25'), 'mån 4 jan');
  assert.equal(formatDate('2027-12-30', '2026-12-25'), 'tors 30 dec 2027');
  assert.equal(formatDate('2025-12-30', '2026-12-25'), 'tis 30 dec 2025');
  assert.equal(relative('2026-12-28', '2026-12-25'), 'på måndag');
  assert.equal(relative('2026-12-22', '2026-12-25'), 'för 3 dagar sedan');
  assert.ok(!isISO('2026-02-30'));
  assert.ok(!isISO('2026-2-3'));
});

test('the next date with a given day', () => {
  assert.equal(nextWithDay(25, '2026-12-25'), '2026-12-25'); assert.equal(nextWithDay(24, '2026-12-25'), '2027-01-24');
  assert.equal(nextWithDay(31, '2027-02-03'), '2027-02-28'); assert.equal(nextWithDay(30, '2027-02-28'), '2027-02-28'); assert.equal(nextWithDay(1, '2026-12-31'), '2027-01-01');
});

test('ordinals', () => assert.deepEqual([1, 2, 3, 11, 12, 21, 22, 23, 31].map(nthDay), ['1:a', '2:a', '3:e', '11:e', '12:e', '21:a', '22:a', '23:e', '31:a']));

test('Swedish bank holidays', () => {
  assert.equal(easterSunday(2026), '2026-04-05');
  assert.equal(easterSunday(2027), '2027-03-28');
  assert.equal(holidayName('2026-05-14'), 'Kristi himmelsfärdsdag');
  assert.equal(holidayName('2026-06-19'), 'Midsommarafton');
  assert.equal(holidayName('2027-06-25'), 'Midsommarafton');
  assert.ok(!isBankDay('2026-12-24'));
  assert.equal(bankDayOnOrAfter('2026-12-24'), '2026-12-28');
  assert.equal(bankDayOnOrBefore('2026-12-27'), '2026-12-23');
  assert.equal(bankDayOnOrAfter('2026-12-31'), '2027-01-04');
});

test('money months follow payday', () => {
  assert.deepEqual(periodRange('2026-12', 1), { from: '2026-12-01', to: '2026-12-31' });
  assert.deepEqual(periodRange('2027-01', 25), { from: '2026-12-25', to: '2027-01-24' });
  assert.deepEqual(periodRange('2026-12', 10), { from: '2026-12-10', to: '2027-01-09' });
  for (const day of [1, 5, 15, 16, 25, 28]) for (const d of ['2026-12-01', '2026-12-15', '2026-12-25', '2027-02-28', '2028-02-29']) {
    const { from, to } = periodRange(periodOf(d, day), day);
    assert.ok(from <= d && d <= to, `${d} with day ${day}`);
  }
});

test('recurring dates never drift', () => {
  const t = { start: '2026-01-31', unit: 'month' as const, every: 1, amount: 1 };
  assert.deepEqual(termDates(t, '2026-01-01', '2026-05-31'), ['2026-01-31', '2026-02-28', '2026-03-31', '2026-04-30', '2026-05-31']);
  assert.deepEqual(termDates({ ...t, start: '2026-02-28', eom: true }, '2026-02-01', '2026-04-30'), ['2026-02-28', '2026-03-31', '2026-04-30']);
  assert.deepEqual(termDates({ ...t, start: '2026-02-28' }, '2026-03-01', '2026-04-30'), ['2026-03-28', '2026-04-28']);
  assert.deepEqual(termDates({ ...t, unit: 'week', every: 2, start: '2026-12-04' }, '2026-12-20', '2027-01-20'), ['2027-01-01', '2027-01-15']);
  assert.deepEqual(termDates({ ...t, unit: 'once', start: '2026-12-04' }, '2026-12-01', '2026-12-31'), ['2026-12-04']);
  assert.deepEqual(termDates({ ...t, until: '2026-02-28' }, '2026-01-01', '2026-12-31'), ['2026-01-31', '2026-02-28']);
  // A window far away gives the same dates as walking the whole way.
  const all = termDates({ ...t, every: 3 }, '2026-01-01', '2060-12-31');
  assert.deepEqual(termDates({ ...t, every: 3 }, '2050-01-01', '2060-12-31'), all.filter((d) => d >= '2050-01-01'));
});
