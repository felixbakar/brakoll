import test from 'node:test';
import assert from 'node:assert/strict';
import { parseBuys } from '../../src/core/parse-buy.ts';
import { paydayPlan, roundLimit, suggestBudgets } from '../../src/core/plan.ts';
import { bill, data, rec, recMap } from './helpers.ts';

const T = '2026-12-25', kr = (n: number) => n * 100; // a Friday

test('purchases written the way people talk', () => {
  const is = (s: string, ...want: [string, number, string?, string?][]) => assert.deepEqual(parseBuys(s, T).map((b) => [b.text, b.amount, b.date, b.category]), want.map(([t, a, d, c]) => [t, Math.round(a * 100), d ?? T, c ?? 'ovrigt']), s);
  is('willys 245', ['Willys', 245, T, 'mat']); is('245 willys', ['Willys', 245, T, 'mat']); is('Willys 245 kronor', ['Willys', 245, T, 'mat']); is('willys 245,50', ['Willys', 245.5, T, 'mat']);
  is('willys 245, espresso house 45', ['Willys', 245, T, 'mat'], ['Espresso house', 45, T, 'noje']);
  is('willys 245 och kaffe 45', ['Willys', 245, T, 'mat'], ['Kaffe', 45, T, 'noje']); is('bröd och mjölk 60', ['Bröd och mjölk', 60, T, 'mat']);
  is('i går willys 1 245, kaffe 45', ['Willys', 1245, '2026-12-24', 'mat'], ['Kaffe', 45, '2026-12-24', 'noje']); is('kaffe 45 igår\nbuss 39', ['Kaffe', 45, '2026-12-24', 'noje'], ['Buss', 39, T, 'transport']);
  is('kaffe 45 i måndags', ['Kaffe', 45, '2026-12-21', 'noje']); is('kaffe 45 i fredags', ['Kaffe', 45, '2026-12-18', 'noje']); is('skor 899 20/12', ['Skor', 899, '2026-12-20', 'klader']); is('skor 899 den 3 dec', ['Skor', 899, '2026-12-03', 'klader']); is('skor 899 28 dec', ['Skor', 899, '2025-12-28', 'klader']);
  is('köpte lunch för 119:-', ['Lunch', 119, T, 'noje']); is('24.50 kaffe', ['Kaffe', 24.5, T, 'noje']); is('willys 245kr', ['Willys', 245, T, 'mat']); is('hej'); is(''); is('0 kr'); is('99', ['', 99]);
});

test('the plan for the next salary', () => {
  const bills = [bill({ id: 'l', kind: 'income', name: 'Lön', category: 'lon', method: 'autogiro', start: '2026-09-25', amount: kr(21000) }), bill({ id: 'b', kind: 'income', name: 'Bidrag', category: 'bidrag', method: 'autogiro', start: '2026-10-20', amount: kr(1000) }), bill({ id: 'h', name: 'Hyra', start: '2026-10-29', amount: kr(6000) }), bill({ id: 'f', name: 'Försäkring', start: '2027-01-15', amount: kr(2400), unit: 'month', every: 12 })];
  const goals = [{ id: 'g', createdAt: 0, updatedAt: 0, name: 'Resa', target: kr(5000), monthly: kr(800), deposits: [] }, { id: 'k', createdAt: 0, updatedAt: 0, name: 'Klar', target: kr(100), monthly: kr(50), deposits: [{ id: 'x', date: '2026-12-01', amount: kr(100) }] }];
  const paid = recMap(rec('h', '2026-10-29'), rec('h', '2026-11-29'), rec('l', '2026-12-25', { paidOn: '2026-12-23', amount: kr(21000) })), d = data({ bills, goals } as never), p = paydayPlan(d, paid, T)!;
  assert.deepEqual([p.from, p.to, p.days], ['2026-12-23', '2027-01-24', 33], 'from this salary to the day before the next'); assert.equal(p.income, kr(22000));
  assert.deepEqual(p.bills.map((o) => o.bill.id), ['h', 'f']); assert.equal(p.billSum, kr(8400)); assert.deepEqual(p.goals.map((g) => [g.goal.id, g.amount, g.done]), [['g', kr(800), false]]);
  assert.equal(p.free, kr(22000 - 8400 - 800)); assert.equal(p.perDay, Math.floor(kr(12800) / 33));
  assert.equal(paydayPlan(d, paid, '2027-01-04')!.from, '2027-01-25', 'later on it is about the next one'); assert.equal(paydayPlan(data({ bills: [bills[2]] }), recMap(), T), null);
});

test('budgets are suggested from three full months', () => {
  const buy = (id: string, date: string, amount: number, category: string) => ({ id, createdAt: 0, updatedAt: 0, date, amount: kr(amount), kind: 'expense' as const, category, text: '' });
  const d = data({ txns: [buy('1', '2026-09-10', 3000, 'mat'), buy('2', '2026-10-10', 2000, 'mat'), buy('3', '2026-11-10', 2500, 'mat'), buy('4', '2026-12-10', 9999, 'mat'), buy('5', '2026-11-01', 60, 'noje')] as never });
  assert.deepEqual(suggestBudgets(d, T), [{ id: 'mat', usual: kr(2500) }]); assert.equal(roundLimit(kr(2467)), kr(2500)); assert.equal(roundLimit(kr(12)), kr(50));
  assert.deepEqual(suggestBudgets(data({ txns: [buy('1', '2026-11-10', 300, 'mat')] as never }), T), [{ id: 'mat', usual: kr(300) }], 'one month of history is one month');
});
