import { test } from 'node:test';
import assert from 'node:assert/strict';
import { apart, ask, examples, find, fold } from '../../src/core/search.ts';
import { byCategory } from '../../src/core/economy.ts';
import { addMonthKey } from '../../src/core/dates.ts';
import { periodOf, periodRange } from '../../src/core/period.ts';
import { demoData } from '../../src/data/demo.ts';

const day = '2026-12-25';
const d = demoData(day), recs = new Map(d.recs.map((r) => [r.id, r]));
const look = (q: string, all = false) => find(q, d, recs, day, all)!;
const time = (q: string, start = 1) => { const a = ask(q, day, start); return `${a.from ?? ''}..${a.to ?? ''}`; };

test('times in a question', () => {
  const want: [string, string][] = [
    ['mat i november', '2026-11-01..2026-11-30'], ['MAT NOV', '2026-11-01..2026-11-30'], ['november 2025', '2025-11-01..2025-11-30'], ["nov '25", '2025-11-01..2025-11-30'], ['november förra året', '2025-11-01..2025-11-30'], ['november i år', '2026-11-01..2026-11-30'],
    ['januari', '2026-01-01..2026-01-31'], ['obetalda i januari', '2027-01-01..2027-01-31'], ['2026-11', '2026-11-01..2026-11-30'], ['2026-11-05', '2026-11-05..2026-11-05'], ['5 nov', '2026-11-05..2026-11-05'], ['den 5:e nov', '2026-11-05..2026-11-05'], ['5/11 2025', '2025-11-05..2025-11-05'],
    ['31 feb', '2026-02-28..2026-02-28'], ['i dag', '2026-12-25..2026-12-25'], ['igår', '2026-12-24..2026-12-24'], ['i fredags', '2026-12-18..2026-12-18'], ['i torsdags', '2026-12-24..2026-12-24'], ['i måndags', '2026-12-21..2026-12-21'],
    ['den här veckan', '2026-12-21..2026-12-27'], ['förra veckan', '2026-12-14..2026-12-20'], ['nästa vecka', '2026-12-28..2027-01-03'], ['förra månaden', '2026-11-01..2026-11-30'], ['nästa månad', '2027-01-01..2027-01-31'], ['i år', '2026-01-01..2026-12-31'], ['i fjol', '2025-01-01..2025-12-31'], ['2025', '2025-01-01..2025-12-31'],
    ['senaste 30 dagarna', '2026-11-26..2026-12-25'], ['senaste två veckorna', '2026-12-12..2026-12-25'], ['de senaste tre månaderna', '2026-09-26..2026-12-25'], ['kommande 14 dagar', '2026-12-25..2027-01-08'], ['i höst', '2026-09-01..2026-11-30'], ['i somras', '2026-06-01..2026-08-31'], ['vintern 2025', '2025-12-01..2026-02-28'],
    ['sedan oktober', '2026-10-01..2026-12-25'], ['före november', '..2026-10-31'], ['till och med 5 nov', '..2026-11-05'], ['mellan sep och nov', '2026-09-01..2026-11-30'], ['från 1 nov till 15 nov', '2026-11-01..2026-11-15'], ['1 nov - 15 nov', '2026-11-01..2026-11-15'], ['var är hyran', '..'], ['willys', '..'],
  ];
  for (const [q, w] of want) assert.equal(time(q), w, q);
  // With the month counted from payday, a month is the same days as in the rest of the app.
  assert.equal(time('mat i november', 25), '2026-10-25..2026-11-24'); assert.equal(time('förra månaden', 25), '2026-11-25..2026-12-24');
});

test('amounts, states and names in a question', () => {
  const a = (q: string) => { const x = ask(q, day); return [x.min, x.max, x.status, x.kind, x.groups.map((g) => g.map((w) => w.text).join('+')).join('|')]; };
  assert.deepEqual(a('över 500 kr'), [50001, null, null, null, '']); assert.deepEqual(a('minst 1 000'), [100000, null, null, null, '']); assert.deepEqual(a('under 99,50'), [null, 9949, null, null, '']); assert.deepEqual(a('>500 willys'), [50001, null, null, null, 'willys']);
  assert.deepEqual(a('mellan 100 och 200 kr'), [10000, 20000, null, null, '']); assert.deepEqual(a('149 kr'), [14900, 14999, null, null, '']); assert.deepEqual(a('149,50 kr'), [14950, 14950, null, null, '']); assert.deepEqual(a('över tusen'), [100001, null, null, null, '']);
  assert.deepEqual(a('Hur mycket har jag lagt på mat?'), [null, null, null, null, 'mat']); assert.deepEqual(a('obetalda räkningar'), [null, null, 'open', 'bill', '']); assert.deepEqual(a('inte betalda'), [null, null, 'open', null, '']); assert.deepEqual(a('försenade'), [null, null, 'overdue', null, '']);
  assert.deepEqual(a('när betalade jag hyran'), [null, null, 'paid', null, 'hyran']); assert.deepEqual(a('ICA och Willys'), [null, null, null, null, 'ICA|Willys']); assert.deepEqual(a('ICA Kvantum'), [null, null, null, null, 'ICA+Kvantum']); assert.deepEqual(a('per'), [null, null, null, null, 'per']);
  assert.equal(fold('Försäkring Å'), 'forsakring a'); assert.equal(apart('wilys', 'willys', 2), 1); assert.equal(apart('brebdand', 'bredband', 2), 1); assert.ok(apart('abc', 'xyz', 1) > 1 && apart('a', 'abcdef', 2) > 2);
});

test('answers agree with the rest of the app', () => {
  for (const [name, id] of [['mat', 'mat'], ['transport', 'transport'], ['nöje', 'noje']]) for (const m of ['07', '08', '09', '10', '11', '12']) {
    const { from, to } = periodRange(`2026-${m}`, 1), want = byCategory(d, recs, from, to, day).find((c) => c.id === id)?.amount ?? 0;
    assert.equal(look(`${name} 2026-${m}`).cost, want, `${name} ${m}`);
  }
  const every = byCategory(d, recs, '2026-11-01', '2026-11-30', day).reduce((a, c) => a + c.amount, 0); assert.equal(look('allt i november').cost, every);
  const parts = ['mat', 'transport'].reduce((a, q) => a + look(`${q} i november`).cost, 0); assert.equal(look('mat och transport i november').cost, parts);
});

test('names are found the way people write them', () => {
  const names = (q: string) => [...new Set([...look(q).occs.map((o) => o.bill.name), ...look(q).buys.map((t) => t.text)])].sort();
  assert.deepEqual(names('hyran'), ['Hyra']); assert.deepEqual(names('elen'), ['Elhandel', 'Elnät']); assert.deepEqual(names('försäkringar'), ['Hemförsäkring', 'Kattförsäkring']); assert.deepEqual(names('ica'), ['ICA Kvantum']); assert.deepEqual(names('buss'), ['Karlstadsbuss']);
  assert.deepEqual(names('wilys'), ['Willys']); assert.match(look('wilys').note!, /willys/); assert.deepEqual(names('tandlakare'), ['Tandläkare']); assert.deepEqual(names('5050-1055'), ['Hyra']); assert.deepEqual(names('1234567897'), ['Hyra']); assert.deepEqual(names('1 150'), ['Tandläkare']);
  assert.match(look('bensin').note!, /Inget heter ”bensin”/); assert.equal(look('xyzzy').occs.length + look('xyzzy').buys.length, 0); assert.equal(find('i', d, recs, day), null);
  assert.ok(look('hyra').bills.length === 1 && look('hyra').lastPaid === '2026-11-27' && look('hyra').yearly === 7740000 && look('hyra').perMonth === 322500);
  // Limits are about the amount that is shown, not my half of it.
  assert.equal(look('hyra under 5000').occs.length, 0); assert.ok(look('obetalda').occs.every((o) => o.status !== 'paid') && look('obetalda').occs[0].status === 'overdue');
  assert.ok(look('willys').buys[0].date > look('willys').buys[1].date); const big = look('dyraste köp i höst').buys; assert.ok(big.length > 5 && big.every((t, i) => !i || t.amount <= big[i - 1].amount));
});

test('no question breaks the search', () => {
  const bits = ['mat', 'hyra', 'i', 'november', '2026', '5', 'nov', 'över', 'under', '500', 'kr', 'mellan', 'och', 'till', '-', 'från', 'sedan', 'senaste', 'två', 'veckorna', 'nästa', 'förra', 'året', 'obetalda', 'betalade', 'jag', '>', '<', '12/13', '99/99', '0', '2026-99-99', '€', '((', '\\', '1 000 000 000 000', 'å', '’', '🐈', 'willys', 'max', 'dyraste', 'hundra', 'tusen', 'var', 'sommaren'];
  let seed = 7; const next = (n: number) => (seed = (seed * 48271) % 2147483647) % n;
  for (let i = 0; i < 4000; i++) {
    const q = Array.from({ length: 1 + next(6) }, () => bits[next(bits.length)]).join(' '), f = find(q, d, recs, day);
    if (f) assert.ok(Number.isSafeInteger(f.cost) && f.cost >= 0 && !/undefined|NaN|null/.test(f.title), `${q}: ${f.title}`);
  }
  const tips = examples(d, recs, day); assert.ok(tips.length >= 4); assert.deepEqual(examples({ ...d, bills: [], txns: [] }, new Map(), day), []);
});

test('the answers agree whatever day the month begins, also on that very day', () => {
  const name = (k: string) => `${['januari', 'februari', 'mars', 'april', 'maj', 'juni', 'juli', 'augusti', 'september', 'oktober', 'november', 'december'][Number(k.slice(5)) - 1]} ${k.slice(0, 4)}`;
  for (const start of [1, 10, 15, 16, 25, 28]) for (const now of ['2026-12-25', '2026-12-24', '2027-01-01', '2027-01-31', '2027-02-28', '2027-03-01', '2027-06-15']) {
    const demo = demoData(now), x = { ...demo, settings: { ...demo.settings, periodDay: start } }, r = new Map(x.recs.map((v) => [v.id, v])), cur = periodOf(now, start);
    for (let k = 0; k < 6; k++) {
      const key = addMonthKey(cur, -k), { from, to } = periodRange(key, start), cats = byCategory(x, r, from, to, now), food = cats.find((c) => c.id === 'mat')?.amount ?? 0, every = cats.reduce((a, c) => a + c.amount, 0);
      const ways = [`i ${name(key)}`, ...(k === 0 ? ['den här månaden'] : k === 1 ? ['förra månaden'] : [])];
      for (const w of ways) { assert.equal(find(`mat ${w}`, x, r, now)!.cost, food, `${start} ${now} mat ${w}`); assert.equal(find(`allt ${w}`, x, r, now)!.cost, every, `${start} ${now} allt ${w}`); }
    }
  }
});
