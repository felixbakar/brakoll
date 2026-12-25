import test from 'node:test';
import assert from 'node:assert/strict';
import { cancelText, lastDay } from '../../src/core/cancel.ts';

const T = '2026-12-25';
test('a termination names the right last day', () => {
  assert.equal(lastDay({ noticeMonths: 3 }, T), '2027-03-25'); assert.equal(lastDay({ bindingUntil: '2027-08-01', noticeMonths: 3 }, T), '2027-08-01', 'bound longer than the notice'); assert.equal(lastDay({ bindingUntil: '2027-01-10', noticeMonths: 3 }, T), '2027-03-25');
  assert.equal(lastDay({ bindingUntil: '2026-01-01' }, T), null); assert.equal(lastDay({}, T), null);
  const t = cancelText({ name: 'Bredband', noticeMonths: 1 }, T, ' Sam ', '123'); assert.match(t, /från och med mån 25 jan, eller tidigare/); assert.match(t, /Kundnummer: 123\nMed vänlig hälsning\nSam$/);
  assert.match(cancelText({ name: 'Film' }, T, '', ''), /så snart som möjligt[\s\S]*hälsning$/);
});
