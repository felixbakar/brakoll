import { test } from 'node:test';
import assert from 'node:assert/strict';
import { editTerm, editTerms, nominals, withLater } from '../../src/core/bills.ts';
import { addDays } from '../../src/core/dates.ts';
import { insights } from '../../src/core/economy.ts';
import { trialIcs } from '../../src/core/ics.ts';
import { formatKr } from '../../src/core/money.ts';
import { readBill, readData } from '../../src/core/validate.ts';
import { packBills, unpackBills } from '../../src/core/share.ts';
import type { Bill, Term } from '../../src/core/types.ts';

const day = '2026-12-25', none = new Map();
const bill = (t: Partial<Term>, more: object = {}) => readBill({ id: 'b', name: 'Bredband', terms: [{ start: '2026-12-28', unit: 'month', every: 1, amount: 19900, ...t }], ...more })!;
const show = (b: Bill, to = '2027-05-31') => nominals(b, '2026-12-01', to).map((n) => `${n.nominal} ${n.term.amount / 100}`);

test('a known price takes over on the right day without moving any due date', () => {
  const b = bill({}), later = { from: '2027-02-10', amount: 39900 };
  assert.deepEqual(show({ ...b, terms: withLater(b.terms, later) }), ['2026-12-28 199', '2027-01-28 199', '2027-02-28 399', '2027-03-28 399', '2027-04-28 399', '2027-05-28 399']);
  let seed = 11; const next = (n: number) => (seed = (seed * 48271) % 2147483647) % n;
  for (let i = 0; i < 1500; i++) {
    const unit = next(4) ? 'month' : 'week', start = addDays('2026-01-01', next(400)), x = bill({ start, unit, every: 1 + next(unit === 'week' ? 4 : 12), eom: unit === 'month' && !next(5), day: null }), from = addDays(start, 1 + next(500));
    const y = { ...x, terms: withLater(x.terms, { from, amount: 5 }) }, a = nominals(x, start, '2029-12-31'), c = nominals(y, start, '2029-12-31');
    assert.deepEqual(c.map((n) => n.nominal), a.map((n) => n.nominal), `${start} ${unit} ${x.terms[0].every} ${from}`); assert.ok(c.every((n) => (n.nominal >= from) === (n.term.amount === 5)));
  }
});

test('changing a bill with a known price later', () => {
  const b = bill({}), two = { ...b, terms: editTerms(b, none, day, b.terms[0], { from: '2027-02-28', amount: 39900 }) }, e = editTerm(two, none, day);
  assert.deepEqual([e.term.amount, e.later?.amount, e.later?.start, e.next], [19900, 39900, '2027-02-28', '2026-12-28']);
  // Saving without touching the prices keeps them exactly.
  assert.equal(editTerms(two, none, day, e.term, { from: '2027-02-28', amount: 39900 }), two.terms); assert.equal(editTerms(b, none, day, b.terms[0], null), b.terms);
  // Now cheaper, later the same. Then no change after all.
  assert.deepEqual(show({ ...two, terms: editTerms(two, none, day, { ...e.term, amount: 9900 }, { from: '2027-02-28', amount: 39900 }) }, '2027-03-31'), ['2026-12-28 99', '2027-01-28 99', '2027-02-28 399', '2027-03-28 399']);
  assert.deepEqual(show({ ...two, terms: editTerms(two, none, day, e.term, null) }, '2027-03-31'), ['2026-12-28 199', '2027-01-28 199', '2027-02-28 199', '2027-03-28 199']);
  // What is paid keeps its price when the later one is already in force.
  const paid = new Map(['2026-12-28', '2027-01-28', '2027-02-28'].map((n) => [`b|${n}`, { id: `b|${n}`, billId: 'b', nominal: n, status: 'paid' as const, createdAt: 1, updatedAt: 1 }])), now = editTerm(two, paid, '2027-03-05');
  assert.deepEqual([now.term.amount, now.later], [39900, null]);
  assert.deepEqual(show({ ...two, terms: editTerms(two, paid, '2027-03-05', { ...now.term, start: '2027-03-28', amount: 45000 }, null) }, '2027-04-30'), ['2026-12-28 199', '2027-01-28 199', '2027-02-28 399', '2027-03-28 450', '2027-04-28 450']);
});

test('the app speaks up before a price changes and before a trial ends', () => {
  const say = (b: Bill, today: string) => insights(readData({ bills: [b] }).data, none, today, { kr: formatKr, date: (d) => d }).filter((x) => /^(soon|trial)/.test(x.id)).map((x) => `${x.title}. ${x.body}`);
  const b = bill({}, { subscription: true }), two = { ...b, terms: withLater(b.terms, { from: '2027-02-01', amount: 39900 }) };
  assert.deepEqual(say(two, day), []); // too early
  assert.deepEqual(say(two, '2027-01-20').map((s) => s.replace(/\u00a0/g, ' ')), ['Bredband höjs 2027-02-28. Från 199 kr till 399 kr. Det blir 2 400 kr mer per år. Säg upp innan dess om du inte vill betala det.']);
  const free = bill({ start: '2027-01-26' }, { subscription: true, trial: '2027-01-25' });
  assert.match(say(free, day)[0], /gratis till 2027-01-25/); assert.deepEqual(say(free, '2027-01-20'), []); assert.deepEqual(say({ ...free, end: day }, day), []);
  assert.equal(readBill({ ...free, trial: 'x' })!.trial, null); assert.equal(readBill({ id: 'a', terms: free.terms })!.trial, null);
  const ics = trialIcs(free, '2027-01-25', '199 kr varje månad', 0); assert.match(ics, /DTSTART;VALUE=DATE:20270125/); assert.match(ics, /TRIGGER:-P0DT15H/); assert.match(ics, /Sista dagen gratis: Bredband/);
});

test('a later price follows with a bill to another phone', async () => {
  const b = bill({ start: '2026-10-28' }), two = { ...b, terms: withLater(b.terms, { from: '2027-02-01', amount: 39900 }) }, [got] = (await unpackBills(await packBills([{ bill: two, next: day.slice(0, 8) + '28' }])))!;
  assert.deepEqual(show({ ...got, id: 'x' } as Bill, '2027-03-31'), ['2026-12-28 199', '2027-01-28 199', '2027-02-28 399', '2027-03-28 399']);
  assert.equal((await unpackBills(await packBills([{ bill: b, next: '2026-12-28' }])))![0].terms.length, 1);
});
