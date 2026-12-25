import test from 'node:test';
import assert from 'node:assert/strict';
import { applyTerm, estimate, lastHandled, nextOpen, occurrences, overdue, toAutoSettle, yearlyCost } from '../../src/core/bills.ts';
import { bill, data, rec, recMap } from './helpers.ts';
import { everydaySpend, iOwe, balanceToday, billAccount, byCategory, forecast, insights, loanLeft, mineOf, monthTotals, openDebts, owedToMe, pace, summarize, yearReview } from '../../src/core/economy.ts';
import { balanceAfter, balanceNow, payoffPlan } from '../../src/core/loans.ts';
import type { Bill } from '../../src/core/types.ts';
import { inCalendar, repeatRule, toIcs, toRepeatingIcs } from '../../src/core/ics.ts';
import { readRec } from '../../src/core/validate.ts';

const T = '2026-12-25';
const kr = (n: number) => n * 100;

test('status follows the last safe bank day', () => {
  const b = bill({ start: '2026-12-27' }); // a Sunday after three bank holidays
  const [o] = occurrences([b], recMap(), '2026-12-01', '2026-12-31', '2026-12-20');
  assert.equal(o.payBy, '2026-12-23');
  assert.equal(o.status, 'soon');
  const auto = occurrences([bill({ start: '2026-12-27', method: 'autogiro' })], recMap(), '2026-12-01', '2026-12-31', '2026-12-28')[0];
  assert.equal(auto.payBy, '2026-12-28');
  assert.equal(auto.status, 'soon');
  const manual = occurrences([b], recMap(), '2026-12-01', '2026-12-31', '2026-12-28')[0];
  assert.equal(manual.status, 'overdue');
  const income = occurrences([bill({ kind: 'income', start: '2026-12-25' })], recMap(), '2026-12-01', '2026-12-31', T)[0];
  assert.equal(income.payBy, '2026-12-23');
});

test('old unpaid bills stay visible until handled', () => {
  const b = bill({ start: '2026-10-28' });
  assert.deepEqual(overdue([b], recMap(), T).map((o) => o.nominal), ['2026-10-28', '2026-11-28']);
  assert.deepEqual(overdue([b], recMap(rec('b1', '2026-10-28')), T).map((o) => o.nominal), ['2026-11-28']);
  assert.equal(nextOpen(b, recMap(rec('b1', '2026-10-28'), rec('b1', '2026-11-28')), T)!.nominal, '2026-12-28');
});

test('a new price never rewrites what was paid', () => {
  const b = bill({ start: '2026-10-28', amount: kr(100) });
  const recs = recMap(rec('b1', '2026-10-28', { amount: kr(100) }), rec('b1', '2026-11-28', { amount: kr(100) }));
  const handled = lastHandled(b, recs);
  assert.equal(handled, '2026-11-28');
  const next = { ...b, terms: applyTerm(b, { start: '2026-12-30', unit: 'month', every: 1, amount: kr(120) }, handled) };
  const list = occurrences([next], recs, '2026-10-01', '2027-02-28', T);
  assert.deepEqual(list.map((o) => [o.due, o.amount]), [['2026-10-28', kr(100)], ['2026-11-28', kr(100)], ['2026-12-30', kr(120)], ['2027-01-30', kr(120)], ['2027-02-28', kr(120)]]);
  // Without history the term is simply replaced.
  assert.equal(applyTerm(b, { start: '2027-01-01', unit: 'month', every: 1, amount: 1 }, null).length, 1);
});

test('the wanted day survives a new price in February', () => {
  const b = bill({ start: '2027-01-31' });
  const recs = recMap(rec('b1', '2027-01-31', { amount: kr(100) }));
  const next = { ...b, terms: applyTerm(b, { start: '2027-02-28', unit: 'month', every: 1, day: 31, amount: kr(120) }, '2027-01-31') };
  assert.deepEqual(occurrences([next], recs, '2027-01-01', '2027-04-30', T).map((o) => o.due), ['2027-01-31', '2027-02-28', '2027-03-31', '2027-04-30']);
});

test('paid history survives when its schedule is gone', () => {
  const b = bill({ start: '2026-12-15' });
  const recs = recMap(rec('b1', '2026-11-03', { amount: kr(77) }));
  assert.equal(occurrences([b], recs, '2026-11-01', '2026-11-30', T)[0].amount, kr(77));
});

test('moved due dates, one-time amounts, skipping, ending and pausing', () => {
  const b = bill({ start: '2026-11-28' });
  const moved = recMap(rec('b1', '2026-11-28', { status: null, due: '2026-12-10', amount: kr(55) }));
  const list = occurrences([b], moved, '2026-12-01', '2026-12-31', '2026-12-01');
  assert.deepEqual(list.map((o) => [o.due, o.amount]), [['2026-12-10', kr(55)], ['2026-12-28', kr(100)]]);
  assert.equal(occurrences([{ ...b, end: '2026-12-01' }], recMap(), '2026-12-01', '2027-12-31', T).length, 0);
  assert.equal(occurrences([{ ...b, paused: true }], recMap(rec('b1', '2026-11-28')), '2026-11-01', '2027-12-31', T).length, 1);
});

test('automatic bills settle themselves on the draw day', () => {
  const b = bill({ start: '2026-11-28', method: 'autogiro', autoMark: true }); // Saturday, drawn Monday 30
  assert.deepEqual(toAutoSettle([b], recMap(), '2026-11-29').map((o) => o.nominal), []);
  assert.deepEqual(toAutoSettle([b], recMap(), '2026-11-30').map((o) => o.payBy), ['2026-11-30']);
  assert.deepEqual(toAutoSettle([b], recMap(rec('b1', '2026-11-28', { status: 'skipped' })), '2026-12-30').map((o) => o.nominal), ['2026-12-28']);
});

test('the month adds up', () => {
  const d = data({
    bills: [bill({ id: 'h', start: '2026-12-28', amount: kr(6000), share: 50 }), bill({ id: 'e', name: 'El', start: '2026-12-10', amount: kr(700) }), bill({ id: 'l', kind: 'income', start: '2026-12-25', amount: kr(20000) })],
    txns: [{ id: 't', date: '2026-12-05', amount: kr(500), kind: 'expense', category: 'mat', text: 'ICA' }],
    goals: [{ id: 'g', name: 'Resa', target: kr(10000), monthly: kr(1000), deposits: [] }],
  });
  const s = summarize(d, recMap(rec('e', '2026-12-10', { amount: kr(700) })), '2026-12', T);
  assert.equal(s.billTotal, kr(6700)); assert.equal(s.billPaid, kr(700)); assert.equal(s.billLeft, kr(6000));
  assert.equal(s.myBills, kr(3700));
  assert.equal(s.left, kr(20000 - 3700 - 500 - 1000));
  assert.equal(s.daysLeft, 7);
});

test('the forecast finds the lowest point and counts nothing twice', () => {
  const d = data({
    bills: [bill({ id: 'h', start: '2026-11-28', amount: kr(5000) }), bill({ id: 'l', kind: 'income', start: '2027-01-25', amount: kr(20000) })],
    settings: { balance: { amount: kr(8000), date: '2026-12-20' }, dailySpend: 0 },
    txns: [{ id: 't', date: '2026-12-22', amount: kr(300), kind: 'expense', category: 'mat', text: '' }, { id: 't2', date: '2026-12-20', amount: kr(999), kind: 'expense', category: 'mat', text: '' }],
  });
  const recs = recMap(rec('h', '2026-11-28', { paidOn: '2026-12-21', amount: kr(5000) }));
  assert.equal(balanceToday(d, recs, T), kr(2700));
  const f = forecast(d, recs, T, 60)!;
  assert.equal(f.low.balance, kr(-2300));
  assert.equal(f.low.date, '2026-12-28');
  assert.equal(f.points.at(-1)!.balance, kr(2700 - 5000 + 20000 - 5000)); // 28 Jan too
  const g = forecast(d, recMap(), T, 1)!; // unpaid November bill hits today
  assert.equal(g.points[0].balance, kr(7700 - 5000));
  assert.equal(forecast(data(), recMap(), T, 10), null);
});

test('insights point at real changes', () => {
  const d = data({ bills: [bill({ id: 'n', name: 'Netflix', start: '2026-10-05', amount: kr(149) })], settings: {} });
  const recs = recMap(rec('n', '2026-10-05', { amount: kr(129) }), rec('n', '2026-11-05', { amount: kr(129) }), rec('n', '2026-12-05', { amount: kr(149) }));
  const list = insights(d, recs, T, { kr: String, date: String });
  assert.equal(list.length, 1);
  assert.match(list[0].title, /Netflix har höjts/);
  assert.match(list[0].body, /24000/); // 20 kr × 12
});

test('shared bills are owed until settled', () => {
  const d = data({ bills: [bill({ id: 'h', start: '2026-11-28', amount: kr(6001), share: 50, shareWith: 'Sara' })] });
  const r = rec('h', '2026-11-28', { amount: kr(6001) });
  assert.equal(owedToMe(d, recMap(r), T)[0].amount, 600100 - 300050);
  assert.equal(owedToMe(d, recMap({ ...r, settledOn: '2026-12-01' }), T).length, 0);
});

test('statistics cover bills and spending', () => {
  const d = data({ bills: [bill({ id: 'h', start: '2026-10-28', amount: kr(1000) })], txns: [{ id: 't', date: '2026-12-05', amount: kr(500), kind: 'expense', category: 'boende', text: '' }] });
  assert.deepEqual(monthTotals(d, recMap(), '2026-12', 4, T).map((m) => m.bills), [0, kr(1000), kr(1000), kr(1000)]);
  assert.deepEqual(byCategory(d, recMap(), '2026-12-01', '2026-12-31', T), [{ id: 'boende', amount: kr(1500), bills: kr(1000) }]);
  assert.equal(yearlyCost(d.bills[0], T), kr(12000));
});

test('a bill account with the suggested buffer never goes below zero', () => {
  const d = data({ bills: [bill({ id: 'a', start: '2027-01-15', amount: kr(3600), every: 12 }), bill({ id: 'b', start: '2026-12-28', amount: kr(500) })] });
  const a = billAccount(d, recMap(), T);
  assert.equal(a.monthly, kr(800));
  let bal = a.buffer, n = 0;
  for (const o of occurrences(d.bills, recMap(), T, '2027-12-25', T)) {
    const m = Math.floor((Date.parse(o.due) - Date.parse(T)) / 864e5 / 30.44);
    while (n < m) { bal += a.monthly; n++; }
    bal -= o.amount;
    assert.ok(bal >= 0, `${o.due}: ${bal}`);
  }
});

test('loan plans: extra money helps, avalanche costs least', () => {
  const base = { createdAt: 0, updatedAt: 0, asOf: T, fee: 0 };
  const loans = [{ ...base, id: 'a', name: 'Kort', balance: kr(10000), rate: 20, payment: kr(500) }, { ...base, id: 'b', name: 'Bil', balance: kr(5000), rate: 5, payment: kr(300) }];
  const none = payoffPlan(loans, 0, 'avalanche', T), ava = payoffPlan(loans, kr(500), 'avalanche', T), snow = payoffPlan(loans, kr(500), 'snowball', T);
  assert.ok(none.possible && ava.months < none.months && ava.interest < none.interest);
  assert.ok(ava.interest <= snow.interest);
  assert.ok(snow.loans.find((l) => l.id === 'b')!.months <= ava.loans.find((l) => l.id === 'b')!.months);
  assert.equal(payoffPlan([{ ...loans[0], payment: kr(100) }], 0, 'avalanche', T).possible, false);
  const noInterest = payoffPlan([{ ...loans[1], rate: 0 }], 0, 'avalanche', T);
  assert.equal(noInterest.months, 17); assert.equal(noInterest.interest, 0);
});

test('calendar file is valid and reminds at nine', () => {
  const o = occurrences([bill({ name: 'Hyra, el; och åäö som är ett väldigt långt namn på en räkning för att rader ska brytas', start: '2027-01-04', ocr: '123455' })], recMap(), T, '2027-01-31', T);
  const ics = toIcs(o, 1, Date.UTC(2026, 11, 25));
  assert.ok(ics.split('\r\n').every((l) => new TextEncoder().encode(l).length <= 75));
  assert.match(ics, /DTSTART;VALUE=DATE:20270104/);
  assert.match(ics, /TRIGGER:-P0DT15H/);
  assert.match(ics.replace(/\r\n /g, ''), /Hyra\\, el\\; och åäö/);
  assert.match(toIcs(o, 0, 0), /TRIGGER:PT9H/);
  assert.match(toIcs(o, 3, 0), /TRIGGER:-P2DT15H/);
});

test('a due date moved far away is still found', () => {
  const b = bill({ start: '2026-06-01', unit: 'once' });
  const r = recMap(rec('b1', '2026-06-01', { status: null, due: '2026-12-28' }));
  assert.equal(occurrences([b], r, '2026-12-01', '2026-12-31', T).length, 1);
  assert.equal(occurrences([b], r, '2026-06-01', '2026-06-30', T).length, 0);
});

test('the year in review', () => {
  const d = data({ bills: [bill({ id: 'n', name: 'Netflix', start: '2026-10-05', amount: kr(149) }), bill({ id: 'h', start: '2026-10-28', amount: kr(5000), share: 50 })], txns: [{ id: 't', date: '2026-10-09', amount: kr(700), kind: 'expense', category: 'mat', text: '' }] });
  const recs = recMap(rec('n', '2026-10-05', { amount: kr(129) }), rec('n', '2026-11-05', { amount: kr(149), paidOn: '2026-11-20' }), rec('h', '2026-10-28', { amount: kr(5000) }));
  const y = yearReview(d, recs, '2026', T);
  assert.equal(y.count, 3); assert.equal(y.billTotal, kr(2778)); assert.equal(y.onTime, 2 / 3);
  assert.equal(y.biggest!.id, 'h'); assert.deepEqual(y.dearest, { key: '2026-10', amount: kr(129 + 2500 + 700) }); assert.equal(y.cheapest!.key, '2026-11');
  assert.deepEqual(y.raises, [{ name: 'Netflix', id: 'n', from: kr(129), to: kr(149) }]);
  assert.equal(yearReview(d, recs, '2025', T).count, 0);
});

test('spending pace compares the same days', () => {
  const tx = (id: string, date: string, amount: number) => ({ id, date, amount: kr(amount), kind: 'expense', category: 'mat', text: '' });
  assert.deepEqual(pace(data({ txns: [tx('a', '2026-11-10', 1000), tx('b', '2026-11-29', 9000), tx('c', '2026-12-10', 400)] }), T), { category: 'mat', now: kr(400), before: kr(1000) });
  assert.equal(pace(data({ txns: [tx('a', '2026-11-02', 1000)] }), '2026-12-04'), null);
});

test('varying bills are estimated from history', () => {
  const b = bill({ start: '2025-01-15', variable: true, amount: kr(100) });
  const paid = (l: [string, number][]) => recMap(...l.map(([m, a]) => rec('b1', m + '-15', { amount: kr(a) })));
  assert.equal(estimate(b, paid([['2026-10', 500]]), '2026-11-15'), null);
  assert.equal(estimate(b, paid([['2026-08', 9000], ['2026-09', 400], ['2026-10', 500], ['2026-11', 604]]), '2026-12-15'), kr(500));
  // December was double the autumn last year, and this autumn has cost 10 % more.
  assert.equal(estimate(b, paid([['2025-09', 400], ['2025-10', 400], ['2025-11', 400], ['2025-12', 800], ['2026-09', 440], ['2026-10', 440], ['2026-11', 440]]), '2026-12-15'), kr(880));
  assert.equal(estimate({ ...b, variable: false }, paid([['2026-10', 5], ['2026-11', 5]]), '2026-12-15'), null);
  const next = { ...b, terms: [...b.terms, { start: '2026-12-15', unit: 'month' as const, every: 1, amount: kr(999) }] };
  assert.equal(estimate(next, paid([['2026-10', 500], ['2026-11', 500]]), '2026-12-15'), null);
  const [o] = occurrences([b], paid([['2026-10', 500], ['2026-11', 500]]), '2026-12-01', '2026-12-31', T);
  assert.equal(o.amount, kr(500)); assert.ok(o.estimated);
});

test('loans count themselves down', () => {
  const l = { id: 'a', createdAt: 0, updatedAt: 0, name: 'x', balance: kr(10000), rate: 12, fee: 0, payment: kr(1100), asOf: '2026-10-25' };
  assert.equal(balanceNow(l, '2026-11-24'), kr(10000)); assert.equal(balanceNow(l, '2026-11-25'), kr(9000)); assert.equal(balanceNow(l, T), kr(9000 + 90 - 1100)); assert.equal(balanceNow(l, '2030-01-01'), 0);
});

test('a bill someone else pays only concerns my part', () => {
  const b = bill({ id: 'e', start: '2026-12-27', amount: kr(1000), share: 40, shareWith: 'Sam', payer: 'other', method: 'autogiro', autoMark: true });
  const d = data({ bills: [b], settings: { balance: { amount: kr(5000), date: T } } });
  const [o] = occurrences([b], recMap(), '2026-12-01', '2026-12-31', T);
  assert.equal(o.amount, kr(400)); assert.equal(o.mine, kr(400)); assert.equal(o.payBy, '2026-12-27'); assert.equal(o.status, 'soon');
  assert.equal(toAutoSettle([b], recMap(), '2026-12-30').length, 0);
  assert.deepEqual(iOwe(d, recMap(), T).map((x) => x.amount), [kr(400)]);
  assert.equal(owedToMe(d, recMap(rec('e', '2026-12-27', { amount: kr(400) })), T).length, 0);
  assert.equal(yearlyCost(b, T), kr(4800)); assert.equal(summarize(d, recMap(), '2026-12', T).billTotal, kr(400));
  assert.equal(forecast(d, recMap(), T, 5)!.low.balance, kr(4600));
});

test('a payment on the same day as the balance counts only when it came later', () => {
  const b = bill({ id: 'h', start: '2026-12-28', amount: kr(5000) });
  const d = (at: number) => data({ bills: [b], settings: { balance: { amount: kr(8000), date: T, at } }, txns: [{ id: 't', date: T, createdAt: 50, amount: kr(100), kind: 'expense', category: 'mat', text: '' }] });
  const paid = recMap(rec('h', '2026-12-28', { paidOn: T, amount: kr(5000), updatedAt: 100 }));
  assert.equal(balanceToday(d(60), paid, T), kr(3000)); assert.equal(balanceToday(d(10), paid, T), kr(2900)); assert.equal(balanceToday(d(200), paid, T), kr(8000)); assert.equal(balanceToday(d(0), paid, T), kr(8000));
});

test('an unticked direct debit stays unticked', () => {
  const b = bill({ start: '2026-11-28', method: 'autogiro', autoMark: true });
  assert.equal(toAutoSettle([b], recMap(rec('b1', '2026-11-28', { status: null, held: true })), '2026-12-10').length, 0);
});

test('a loan follows the bill that pays it', () => {
  const l = { id: 'a', createdAt: 0, updatedAt: 0, name: 'Bil', balance: kr(10000), rate: 12, fee: 0, payment: kr(1100), asOf: '2026-10-25', at: 1000, billId: 'b1' };
  const b = bill({ id: 'b1', start: '2026-10-28', amount: kr(1100) }), d = data({ bills: [b], loans: [l] });
  assert.equal(loanLeft(l, d, recMap(), T), kr(10000), 'nothing paid, nothing gone, whatever the calendar says');
  const one = recMap(rec('b1', '2026-10-28', { amount: kr(1100), paidOn: '2026-11-24' }));
  assert.equal(loanLeft(l, d, one, T), kr(10000) + Math.round((kr(10000) * 12 * 30) / 36500) - kr(1100), 'interest by the day until the payment');
  assert.equal(loanLeft(l, d, recMap(rec('b1', '2026-10-28', { amount: kr(1100), paidOn: '2026-10-25', updatedAt: 500 })), T), kr(10000), 'a payment ticked off before the balance was typed in is already in it');
  assert.equal(loanLeft(l, data({ loans: [l] }), one, T), balanceNow(l, T), 'without the bill it counts by the calendar');
  assert.equal(balanceAfter(l, [{ date: '2026-10-26', amount: kr(20000) }, { date: '2026-11-26', amount: kr(1) }]), 0);
});

test('a shared purchase counts my part and is owed until settled', () => {
  const t = (id: string, more: object) => ({ id, createdAt: 0, updatedAt: 0, date: '2026-12-20', amount: kr(300), kind: 'expense' as const, category: 'mat', text: id, share: 50, shareWith: 'Sam', ...more });
  const mine = t('Pizza', { payer: 'me' }), theirs = t('Taxi', { payer: 'other', amount: kr(100) }), done = t('Bio', { payer: 'me', settledOn: '2026-12-21' });
  const d = data({ txns: [mine, theirs, done] as never });
  assert.equal(mineOf(mine as never), kr(150));
  assert.deepEqual(openDebts(d, recMap(), T).map((x) => [x.name, x.amount]).sort(), [['Pizza', kr(150)], ['Taxi', -kr(50)]]);
  assert.deepEqual(byCategory(d, recMap(), '2026-12-01', '2026-12-31', T), [{ id: 'mat', amount: kr(350), bills: 0 }]);
});

test('a bill paid in parts', () => {
  const b = bill({ id: 'b', start: '2026-12-28', amount: kr(1000) }), part = (date: string, n: number) => ({ date, amount: kr(n) });
  const d = data({ bills: [b], settings: { balance: { amount: kr(5000), date: '2026-12-01' } } });
  const half = recMap(rec('b', '2026-12-28', { status: null, paidOn: null, amount: null, parts: [part('2026-12-10', 300), part('2026-12-20', 200)] } as never));
  const o = occurrences([b], half, '2026-12-01', '2026-12-31', T)[0];
  assert.deepEqual([o.status, o.amount, o.left], ['soon', kr(1000), kr(500)]);
  const s = summarize(d, half, '2026-12', T); assert.deepEqual([s.billTotal, s.billPaid, s.billLeft, s.paidCount], [kr(1000), kr(500), kr(500), 0]);
  assert.equal(balanceToday(d, half, T), kr(4500), 'only what has left the account');
  assert.equal(forecast(d, half, T, 10)!.points.at(-1)!.balance, kr(4000));
  const done = recMap(rec('b', '2026-12-28', { amount: kr(1000), paidOn: '2026-12-24', parts: [part('2026-12-10', 300), part('2026-12-20', 200)] } as never));
  assert.equal(balanceToday(d, done, T), kr(4000), 'never counted twice'); assert.equal(occurrences([b], done, '2026-12-01', '2026-12-31', T)[0].left, 0);
  assert.equal(balanceToday(data({ bills: [b], settings: { balance: { amount: kr(5000), date: '2026-12-15' } } }), done, T), kr(4300), 'a part from before the balance is in it already');
  const bad = readRec({ id: 'b|2026-12-28', billId: 'b', nominal: '2026-12-28', parts: [{ date: 'x', amount: 5 }, { date: '2026-12-10', amount: -5 }, null, { date: '2026-12-10', amount: 500 }] })!;
  assert.deepEqual(bad.parts, [{ date: '2026-12-10', amount: 500, hash: null }]); assert.deepEqual(readRec({ id: 'b|2026-12-28', billId: 'b', nominal: '2026-12-28' })!.parts, []);
});

test('everyday spending comes from what was logged', () => {
  const buy = (i: number, date: string, amount: number) => ({ id: 't' + i, createdAt: 0, updatedAt: 0, date, amount, kind: 'expense' as const, category: 'mat', text: '' });
  const txns = [...Array.from({ length: 12 }, (_, i) => buy(i, `2026-12-${String(2 + i * 2).padStart(2, '0')}`, kr(200))), buy(99, '2026-12-10', kr(9000))];
  const d = (dailySpend: number, list: unknown[] = txns) => data({ txns: list as never, settings: { balance: { amount: kr(5000), date: T }, dailySpend } });
  assert.equal(everydaySpend(d(0), T), kr(100), '2 400 kr in 24 days, the television left out');
  assert.equal(everydaySpend(d(kr(150)), T), kr(150), 'the user knows better'); assert.equal(everydaySpend(d(-1), T), 0, 'left out on purpose'); assert.equal(everydaySpend(d(0, txns.slice(0, 5)), T), 0, 'too little to go on');
  assert.equal(forecast(d(0), recMap(), T, 10)!.points.at(-1)!.balance, kr(4000));
});

test('reminders that go on by themselves', () => {
  const t = (more: object) => ({ start: '2026-12-28', unit: 'month' as const, every: 1, amount: 1, ...more });
  assert.equal(repeatRule(t({})), 'FREQ=MONTHLY;INTERVAL=1;BYMONTHDAY=28'); assert.equal(repeatRule(t({ every: 3, day: 30 }), '2027-05-01'), 'FREQ=MONTHLY;INTERVAL=3;BYMONTHDAY=28,29,30;BYSETPOS=-1;UNTIL=20270501');
  assert.equal(repeatRule(t({ eom: true })), 'FREQ=MONTHLY;INTERVAL=1;BYMONTHDAY=28,29,30,31;BYSETPOS=-1'); assert.equal(repeatRule(t({ unit: 'week', every: 2 })), 'FREQ=WEEKLY;INTERVAL=2'); assert.equal(repeatRule(t({ unit: 'once' })), undefined);
  const b = bill({ id: 'b', name: 'Hyra', start: '2026-12-28', amount: 100 }), ics = toRepeatingIcs([{ bill: b, term: b.terms[0], next: '2026-12-28' }], 3, 0);
  assert.match(ics, /DTSTART;VALUE=DATE:20261228\r\nDTEND;VALUE=DATE:20261229\r\nRRULE:FREQ=MONTHLY;INTERVAL=1;BYMONTHDAY=28\r\nSUMMARY:Betala Hyra\r\n/); assert.match(ics, /TRIGGER:-P2DT15H/);
});

test('the app knows what is in the calendar already', () => {
  const day = '2026-12-25', a = bill({ id: 'a', name: 'Hyra', start: '2026-12-28', amount: 100 }), b = bill({ id: 'b', name: 'Gym', start: '2026-12-10', amount: 100 });
  const look = (bills: Bill[], saved: Record<string, string>) => { const c = inCalendar(bills, new Map(), day, saved); return [c.all.length, c.fresh.map((x) => x.bill.id), c.wrong.map((x) => `${x.id} ${x.why}`)]; };
  const key = (x: Bill) => inCalendar([x], new Map(), day, {}).all[0].key, both = { a: key(a), b: key(b) };
  assert.deepEqual(look([a, b], {}), [2, ['a', 'b'], []]); assert.deepEqual(look([a, b], both), [2, [], []]); assert.deepEqual(look([a, b], { a: both.a }), [2, ['b'], []]);
  // The same rhythm next month is not a change, another day is.
  assert.equal(inCalendar([a], new Map(), '2027-03-02', {}).all[0].key, both.a); assert.deepEqual(look([a, { ...b, terms: [{ ...b.terms[0], start: '2026-12-12' }] }], both), [2, [], ['b ändrad']]);
  assert.deepEqual(look([a, { ...b, deletedAt: 5 }], both), [1, [], ['b borttagen']]); assert.deepEqual(look([a, { ...b, paused: true }], both), [1, [], ['b pausad']]);
  // An event that has passed needs no cleaning.
  const once = bill({ id: 'c', name: 'Avgift', start: '2026-12-01', amount: 1 }); once.terms[0].unit = 'once';
  assert.deepEqual(look([once], { c: 'once|2026-12-01' }), [0, [], []]);
});
