import { addDays, addMonths, parts, make, type ISO } from '../core/dates.ts';
import { readData } from '../core/validate.ts';
import { occurrences, payByDate } from '../core/bills.ts';
import type { Data, Rec } from '../core/types.ts';

/** Invented data for trying the app. Lives in its own database, never next to real bills. */
export function demoData(today: ISO): Data {
  const [y, m] = parts(today);
  const back = (n: number, day: number) => { const d = addMonths(make(y, m, 1), -n); return make(...([...parts(d).slice(0, 2), day] as [number, number, number])); };
  const kr = (n: number) => Math.round(n * 100);
  const t = 1_700_000_000_000;
  const at = { createdAt: t, updatedAt: t };
  const month = (start: ISO, amount: number, every = 1) => [{ start, unit: 'month', every, amount: kr(amount) }];
  const bills = [
    { id: 'hyra', name: 'Hyra', category: 'boende', terms: month(back(7, 28), 6450), share: 50, shareWith: 'Sam', method: 'manual', giro: '5050-1055', ocr: '1234567897' },
    { id: 'el', name: 'Elhandel', category: 'el', terms: month(back(7, 27), 540), variable: true, method: 'efaktura' },
    { id: 'stad', name: 'Städhjälp', category: 'hem', terms: month(addMonths(addDays(today, 3), -6), 600), share: 50, shareWith: 'Sam', payer: 'other', method: 'swish' },
    { id: 'elnat', name: 'Elnät', category: 'el', terms: month(back(7, 27), 285), method: 'autogiro', autoMark: true },
    { id: 'bredband', name: 'Bredband', category: 'internet', terms: [{ start: back(7, 28), until: back(2, 28), unit: 'month', every: 1, amount: kr(349) }, { start: back(1, 28), unit: 'month', every: 1, amount: kr(399) }], method: 'manual', subscription: true, bindingUntil: addDays(today, 40), noticeMonths: 1 },
    { id: 'mobil', name: 'Mobil', category: 'internet', terms: month(back(7, 5), 195), method: 'autogiro', autoMark: true, subscription: true },
    { id: 'musik', name: 'Musiktjänst', category: 'streaming', terms: month(back(7, 12), 129), method: 'card', autoMark: true, subscription: true },
    { id: 'film', name: 'Filmtjänst', category: 'streaming', terms: month(back(7, 18), 149), method: 'card', autoMark: true, subscription: true },
    { id: 'hem', name: 'Hemförsäkring', category: 'forsakring', terms: month(addMonths(addDays(today, 34), -12), 1890, 12), method: 'manual' },
    { id: 'katt', name: 'Kattförsäkring', category: 'husdjur', terms: month(back(7, 1), 262), method: 'autogiro', autoMark: true },
    { id: 'tand', name: 'Tandläkare', category: 'halsa', terms: [{ start: addDays(today, -3), unit: 'once', every: 1, amount: kr(1150) }], method: 'manual' },
    { id: 'lon', kind: 'income', name: 'Lön', category: 'lon', terms: month(back(7, 25), 23900), autoMark: true },
  ].map((b) => ({ ...at, ...b }));
  const settings = { ...at, balance: { amount: kr(14250), date: today }, dailySpend: kr(150), partner: 'Sam', soonDays: 5, swish: '46701740606', phones: { sam: '46701740605' } }; // numbers set aside for fiction
  const draft = readData({ bills, settings }).data;
  const el = [612, 548, 471, 455, 498, 603, 790, 905];
  const recs: Rec[] = [];
  for (const o of occurrences(draft.bills, new Map(), back(12, 1), today, today)) {
    if (o.bill.id === 'tand') continue;
    const paidOn = payByDate(o.bill, o.due);
    if (paidOn > today) continue;
    const i = recs.filter((r) => r.billId === 'el').length;
    recs.push({ id: o.id, ...at, billId: o.bill.id, nominal: o.nominal, status: 'paid', paidOn, due: o.due, amount: o.bill.id === 'el' ? kr(el[i % el.length]) : o.amount, auto: o.bill.autoMark, settledOn: o.bill.id === 'hyra' && o.due < addDays(today, -40) ? paidOn : null });
  }
  const shops: [string, string, number, number, number][] = [['Willys', 'mat', 412, 6, 1], ['ICA Kvantum', 'mat', 186, 9, 3], ['Karlstadsbuss', 'transport', 540, 30, 11], ['Plantagen', 'hem', 249, 24, 8], ['Pizzeria', 'noje', 135, 13, 5], ['Apotek', 'halsa', 98, 35, 17], ['Electrokit', 'teknik', 329, 41, 14]];
  const txns = [];
  for (const [text, category, amount, gap, first] of shops) for (let d = first, n = 0; d < 215; d += gap, n++) {
    txns.push({ ...at, id: `t-${text}-${n}`, date: addDays(today, -d), amount: kr(Math.round(amount * (0.75 + ((n * 37 + amount) % 50) / 100))), kind: 'expense', category, text, ...(text === 'Electrokit' && n === 0 ? { returnBy: addDays(today, 16), warrantyUntil: addMonths(today, 36) } : {}) });
  }
  return readData({
    bills, recs, txns, settings,
    budgets: [{ ...at, id: 'mat', amount: kr(3500) }, { ...at, id: 'noje', amount: kr(500) }, { ...at, id: 'transport', amount: kr(600) }],
    goals: [{ ...at, id: 'buffert', name: 'Buffert', target: kr(15000), monthly: kr(800), deposits: [1, 2, 3, 4, 5].map((n) => ({ id: 'd' + n, date: back(n, 25), amount: kr(800) })) }],
    loans: [{ ...at, id: 'csn', name: 'Studielån', balance: kr(48000), asOf: today, rate: 1.98, payment: kr(700), fee: 0 }, { ...at, id: 'soffa', name: 'Soffa på avbetalning', balance: kr(6200), asOf: today, rate: 14.9, payment: kr(550), fee: kr(29) }],
  }).data;
}
