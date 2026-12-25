// The bank is the answer sheet: whatever the user has already ticked off, paid in parts or typed in,
// every krona that left the account must be counted once after an import, and only once.
import test from 'node:test';
import assert from 'node:assert/strict';
import { makeRows } from '../../src/core/bankfile.ts';
import { occurrences, occId } from '../../src/core/bills.ts';
import { addDays } from '../../src/core/dates.ts';
import { findDuplicates } from '../../src/core/duplicates.ts';
import { importChanges, planImport } from '../../src/core/import-plan.ts';
import { readData } from '../../src/core/validate.ts';

let seed = 11;
const r = () => { seed = (seed * 1103515245 + 12345) & 0x7fffffff; return seed / 0x7fffffff; }, ri = (a, b) => a + Math.floor(r() * (b - a + 1)), pick = (a) => a[ri(0, a.length - 1)];
const BILLS = [['Hyra', 'BOSTADSBOLAGET I KARLSTAD'], ['Telia', 'TELIA SVERIGE AB'], ['Netflix', 'NETFLIX.COM'], ['Elhandel', 'KARLSTADS ENERGI'], ['Försäkring', 'LÄNSFÖRSÄKRINGAR'], ['Gymmet', 'AUTOGIRO GYMMET'], ['Bredband', 'BREDBAND2 AB'], ['Studielån', 'CSN']];
const SHOPS = [['Willys', 'WILLYS KARLSTAD'], ['Kaffe', 'ESPRESSO HOUSE'], ['Skor', 'DEICHMANN BERGVIK'], ['Mat', 'ICA MAXI'], ['Buss', 'VÄRMLANDSTRAFIK'], ['Present', 'AKADEMIBOKHANDELN'], ['', 'SWISH +46701740605']];

test('300 random months: everything is counted exactly once', () => {
  const problems = [];
  for (let k = 0; k < 300; k++) {
    let n = 0;
    const today = addDays('2026-01-15', ri(0, 900)), at = { createdAt: 1, updatedAt: 1 }, fresh = (v, id = 'new' + n++) => ({ ...v, id, ...at, deletedAt: null });
    const used = new Set(), sum = (lo, hi) => { let v; do v = ri(lo, hi); while (used.has(v)); used.add(v); return v; }; // the same amount twice is a coin toss for a person too
    const names = BILLS.slice().sort(() => r() - 0.5).slice(0, ri(1, 6));
    const bills = names.map(([name], i) => ({ ...at, id: 'b' + i, kind: 'bill', name, category: 'ovrigt', method: 'manual', terms: [{ start: addDays(today, -ri(60, 95)), unit: 'month', every: 1, amount: sum(5000, 900000) }] }));
    const bank = [], recs = [], txns = [];
    const empty = readData({ bills }).data;
    for (const o of occurrences(empty.bills, new Map(), addDays(today, -90), addDays(today, -4), today)) {
      const text = names[Number(o.bill.id.slice(1))][1], how = pick(['open', 'open', 'ticked', 'ticked', 'parts', 'parts and ticked', 'auto']), rec = { ...at, id: occId(o.bill.id, o.nominal), billId: o.bill.id, nominal: o.nominal };
      const day = addDays(o.payBy, -ri(0, 3));
      // Each month has its own amount, so that months cannot be mixed up.
      const amount = o.amount + ri(-3, 3); if (used.has(amount) && amount !== o.amount) continue; used.add(amount);
      if (how.startsWith('parts')) {
        const first = Math.round(amount * (0.2 + r() * 0.6)), d1 = addDays(day, -ri(2, 8));
        if (used.has(first) || used.has(amount - first)) continue; used.add(first).add(amount - first);
        bank.push({ date: d1, amount: -first, text });
        const parts = [{ date: d1, amount: first }];
        if (how === 'parts') { recs.push({ ...rec, amount, parts }); bank.push({ date: day, amount: -(amount - first), text }); }
        else { recs.push({ ...rec, amount, parts, status: 'paid', paidOn: day }); bank.push({ date: day, amount: -(amount - first), text }); }
      } else {
        bank.push({ date: day, amount: -amount, text });
        if (how === 'ticked') recs.push({ ...rec, status: 'paid', paidOn: addDays(day, ri(-1, 1)), amount }); else if (how === 'auto') recs.push({ ...rec, status: 'paid', paidOn: o.payBy, amount, auto: true }); else recs.push({ ...rec, amount });
      }
    }
    for (let i = ri(3, 25); i > 0; i--) {
      const [mine, text] = pick(SHOPS), date = addDays(today, -ri(1, 80)), amount = sum(1500, 90000);
      bank.push({ date, amount: -amount, text });
      if (r() < 0.35) txns.push({ ...at, id: 't' + i, date: r() < 0.8 ? date : addDays(date, -1), amount, kind: 'expense', category: 'ovrigt', text: mine });
    }
    bank.sort((a, b) => (a.date < b.date ? 1 : -1));
    let d = readData({ bills, recs, txns }).data;
    const map = () => new Map(d.recs.map((x) => [x.id, x]));
    const read = (rows) => {
      const plan = planImport({ rows: makeRows(rows), skipped: 0 }, d, map(), today);
      const x = importChanges({ pays: plan.matches, same: plan.same, txns: plan.rest.map((row) => ({ row, category: 'ovrigt', learned: false })) }, d, map(), fresh);
      const put = (old, list) => [...new Map([...old, ...list].map((y) => [y.id, y])).values()];
      d = readData({ ...d, recs: put(d.recs, x.recs), txns: put(d.txns, x.txns), settings: x.settings }).data;
      return plan;
    };
    const out = -bank.reduce((a, x) => a + x.amount, 0);
    const counted = () => d.recs.reduce((a, x) => a + (x.status === 'paid' ? x.amount : (x.parts ?? []).reduce((b, p) => b + p.amount, 0)), 0) + d.txns.filter((t) => !t.deletedAt && t.kind === 'expense').reduce((a, t) => a + t.amount, 0);
    const first = read(bank);
    if (counted() !== out) problems.push(`${k}: ${counted() - out} öre off, ${JSON.stringify({ today, rest: first.rest, bills: d.bills.map((b) => [b.id, b.name, b.terms[0]]), recs: recs.map((x) => [x.id, x.status, x.amount, x.parts]) }).slice(0, 1500)}`);
    const again = read(bank);
    if (again.matches.length || again.rest.length || again.same.length || counted() !== out) problems.push(`${k}: the same file again is not a no-op`);
    // The same days as another kind of file, where the bank words things a bit differently.
    read(bank.map((x) => ({ ...x, text: 'Kortköp ' + x.date.slice(2).replaceAll('-', '') + ' ' + x.text.toLowerCase() })));
    if (counted() !== out) problems.push(`${k}: ${counted() - out} öre off after another kind of file`);
    if (findDuplicates(d, map(), today).length) problems.push(`${k}: something is still there twice`);
  }
  assert.equal(problems.length, 0, `${problems.length} of 300\n${problems.slice(0, 3).join('\n')}`);
});
