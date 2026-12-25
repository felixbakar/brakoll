import test from 'node:test';
import assert from 'node:assert/strict';
import { formatSwish, swishLink, swishNumber } from '../../src/core/swish.ts';
import { readSettings } from '../../src/core/validate.ts';

test('Swish numbers', () => {
  for (const s of ['070-174 06 05', '0701740605', '+46 70 174 06 05', '0046701740605', '46701740605', '+46 (0)70-174 06 05']) assert.equal(swishNumber(s), '46701740605', s);
  assert.equal(swishNumber('123 118 11 89'), '1231181189');
  for (const s of ['', '070', '5050-1055', '08-123 45 67', '12345678901']) assert.equal(swishNumber(s), null, s);
  assert.equal(formatSwish('46701740605'), '070-174 06 05'); assert.equal(formatSwish('1231181189'), '123 118 11 89');
});

test('Swish links follow the format in the documentation', () => {
  assert.equal(swishLink('46701740605', 292550, 'Hyra & städ'), 'https://app.swish.nu/1/p/sw/?sw=46701740605&amt=2925.50&msg=Hyra%20%26%20st%C3%A4d&edit=amt,msg');
  assert.equal(swishLink('1231181189', 10000), 'https://app.swish.nu/1/p/sw/?sw=1231181189&amt=100.00&edit=amt');
  assert.equal(new URL(swishLink('46701740605', 100, 'x'.repeat(80))).searchParams.get('msg')!.length, 50);
});

test('numbers in the settings are checked', () => {
  const s = readSettings({ swish: '0701740605', phones: { sam: '070-1740606', x: 'nej', y: 5 } });
  assert.deepEqual([s.swish, s.phones], ['46701740605', { sam: '46701740606' }]); assert.deepEqual([readSettings({}).swish, readSettings({}).phones], ['', {}]);
});
