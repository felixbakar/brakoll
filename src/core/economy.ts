import { bankDayOnOrAfter } from './bankdays.ts';
import { findDuplicates } from './duplicates.ts';
import { findRecurring, type BankRow, type Recurring } from './bankfile.ts';
import { addDays, addMonthKey, diffDays, type ISO, type MonthKey } from './dates.ts';
import { cashPart, currentTerm, occurrences, overdue, partsSum, recsOf, yearlyCost, type Occ, type RecMap } from './bills.ts';
import { categoryOf, guessCategory, guessIncome } from './categories.ts';
import { shareOf, type Ore } from './money.ts';
import { periodOf, periodRange } from './period.ts';
import { timesPerYear } from './recurrence.ts';
import { balanceAfter, balanceNow } from './loans.ts';
import type { Bill, Data, Goal, Loan, Txn } from './types.ts';

/** My cost for a purchase, whoever stood at the till. */
export const mineOf = (t: Txn): Ore => shareOf(t.amount, t.share ?? 100);
const theirsOf = (t: Txn): Ore => t.amount - mineOf(t);

export interface PeriodSummary {
  key: MonthKey; from: ISO; to: ISO;
  bills: Occ[]; incomes: Occ[];
  /** Totals use the full amount: that is what leaves the account. */
  billTotal: Ore; billPaid: Ore; billLeft: Ore; paidCount: number; activeCount: number;
  /** My own part, after others have paid back theirs. */
  myBills: Ore;
  income: Ore; spent: Ore; extraIncome: Ore; saving: Ore;
  /** Income minus my bills, spending and planned saving. */
  left: Ore; daysLeft: number; perDay: Ore;
}

const sum = <T>(list: T[], f: (x: T) => number) => list.reduce((a, x) => a + f(x), 0);

export function summarize(d: Data, recs: RecMap, key: MonthKey, today: ISO): PeriodSummary {
  const s = d.settings;
  const { from, to } = periodRange(key, s.periodDay);
  const all = occurrences(d.bills, recs, from, to, today, s.soonDays);
  const bills = all.filter((o) => o.bill.kind === 'bill');
  const incomes = all.filter((o) => o.bill.kind === 'income');
  const active = bills.filter((o) => o.status !== 'skipped');
  const paid = active.filter((o) => o.status === 'paid');
  const txns = d.txns.filter((t) => !t.deletedAt && t.date >= from && t.date <= to);
  const billTotal = sum(active, (o) => o.amount), billLeft = sum(active, (o) => o.left);
  const income = sum(incomes.filter((o) => o.status !== 'skipped'), (o) => o.mine);
  const spent = sum(txns.filter((t) => t.kind === 'expense'), mineOf);
  const extraIncome = sum(txns.filter((t) => t.kind === 'income'), (t) => t.amount);
  const saving = sum(d.goals.filter((g) => !g.deletedAt && goalSaved(g) < g.target), (g) => g.monthly);
  const myBills = sum(active, (o) => o.mine);
  const left = income + extraIncome - myBills - spent - saving;
  const daysLeft = today > to ? 0 : diffDays(today < from ? from : today, to) + 1;
  return {
    key, from, to, bills, incomes, billTotal, billPaid: billTotal - billLeft, billLeft, paidCount: paid.length, activeCount: active.length,
    myBills, income, spent, extraIncome, saving, left, daysLeft, perDay: daysLeft > 0 ? Math.floor(left / daysLeft) : 0,
  };
}

export const goalSaved = (g: Goal): Ore => sum(g.deposits, (x) => x.amount);

export interface ForecastPoint { date: ISO; balance: Ore; events: { name: string; amount: Ore }[] }
export interface Forecast { points: ForecastPoint[]; low: ForecastPoint; start: Ore; daily: Ore }

/** What the known balance has become today, given what was paid and logged since. */
export function balanceToday(d: Data, recs: RecMap, today: ISO): Ore | null {
  const b = d.settings.balance;
  if (!b) return null;
  let v = b.amount;
  // Same day: only what was entered after the balance. Bank rows were already in it.
  const after = (date: ISO, when: number, fromBank: boolean) => date <= today && (date > b.date || (date === b.date && !!b.at && !fromBank && when > b.at));
  const billById = new Map(d.bills.map((x) => [x.id, x]));
  for (const r of recs.values()) {
    const bill = billById.get(r.billId);
    if (!bill || r.deletedAt) continue;
    for (const p of r.parts ?? []) if (after(p.date, r.updatedAt, !!p.hash)) v -= p.amount;
    if (r.status !== 'paid' || !r.paidOn) continue;
    if (after(r.paidOn, r.updatedAt, !!r.txHash || !!r.auto)) v += (bill.kind === 'income' ? 1 : -1) * Math.max(0, (r.amount ?? cashPart(bill, currentTerm(bill, r.nominal).amount)) - partsSum(r));
    if (r.settledOn && after(r.settledOn, r.updatedAt, false)) v += (r.amount ?? 0) - shareOf(r.amount ?? 0, bill.share);
  }
  for (const t of d.txns) {
    if (t.deletedAt) continue;
    // Someone else's payment never touched my account; paying back does.
    if (t.payer !== 'other' && after(t.date, t.createdAt, !!t.hash)) v += t.kind === 'income' ? t.amount : -t.amount;
    if (t.settledOn && after(t.settledOn, t.updatedAt, false)) v += t.payer === 'other' ? -mineOf(t) : theirsOf(t);
  }
  return v;
}

/**
 * Everyday spending per day over the last two months. Large purchases are left out, since they
 * do not come back every day. Needs three weeks and ten purchases to say anything.
 */
export function usualSpend(d: Data, today: ISO): Ore {
  const from = addDays(today, -60), list = d.txns.filter((t) => !t.deletedAt && t.kind === 'expense' && t.date <= today && t.date > from && mineOf(t) < 200_000);
  if (list.length < 10) return 0;
  const span = Math.min(60, diffDays(list.reduce((a, t) => (t.date < a ? t.date : a), today), today) + 1);
  return span < 21 ? 0 : Math.round(sum(list, mineOf) / span / 1000) * 1000;
}
export const everydaySpend = (d: Data, today: ISO): Ore => (d.settings.dailySpend < 0 ? 0 : d.settings.dailySpend || usualSpend(d, today));

export function forecast(d: Data, recs: RecMap, today: ISO, days: number, extra: { name: string; amount: Ore; date: ISO }[] = []): Forecast | null {
  const start = balanceToday(d, recs, today);
  if (start === null) return null;
  const to = addDays(today, days), daily = everydaySpend(d, today);
  const events = new Map<ISO, { name: string; amount: Ore }[]>();
  const add = (date: ISO, name: string, amount: Ore) => {
    const at = date < today ? today : date;
    if (at > to) return;
    const list = events.get(at);
    if (list) list.push({ name, amount }); else events.set(at, [{ name, amount }]);
  };
  for (const o of overdue(d.bills, recs, today)) add(today, o.bill.name, -o.left);
  for (const o of occurrences(d.bills, recs, today, addDays(to, 7), today, d.settings.soonDays)) {
    if (o.status === 'paid' || o.status === 'skipped') continue;
    if (o.status === 'overdue' && o.bill.kind === 'bill') continue; // counted above
    add(o.payBy, o.bill.name, o.bill.kind === 'income' ? o.amount : -o.left);
  }
  for (const x of extra) add(x.date, x.name, x.amount);
  const points: ForecastPoint[] = [];
  let bal = start;
  for (let i = 0; i <= days; i++) {
    const date = addDays(today, i);
    const ev = events.get(date) ?? [];
    bal += sum(ev, (e) => e.amount);
    if (i > 0) bal -= daily;
    points.push({ date, balance: bal, events: ev });
  }
  const low = points.reduce((a, p) => (p.balance < a.balance ? p : a), points[0]);
  return { points, low, start, daily };
}

export interface MonthTotal { key: MonthKey; bills: Ore; spent: Ore; income: Ore }

export function monthTotals(d: Data, recs: RecMap, endKey: MonthKey, count: number, today: ISO, category?: string): MonthTotal[] {
  const out: MonthTotal[] = [];
  for (let i = count - 1; i >= 0; i--) {
    const key = addMonthKey(endKey, -i);
    const { from, to } = periodRange(key, d.settings.periodDay);
    const occ = occurrences(category ? d.bills.filter((b) => b.category === category) : d.bills, recs, from, to, today).filter((o) => o.status !== 'skipped');
    const tx = d.txns.filter((t) => !t.deletedAt && t.date >= from && t.date <= to && (!category || t.category === category));
    out.push({
      key,
      bills: sum(occ.filter((o) => o.bill.kind === 'bill'), (o) => o.mine),
      spent: sum(tx.filter((t) => t.kind === 'expense'), mineOf),
      income: sum(occ.filter((o) => o.bill.kind === 'income'), (o) => o.mine) + sum(tx.filter((t) => t.kind === 'income'), (t) => t.amount),
    });
  }
  return out;
}

/** My cost per category in a date range: bills plus spending. */
export function byCategory(d: Data, recs: RecMap, from: ISO, to: ISO, today: ISO): { id: string; amount: Ore; bills: Ore }[] {
  const map = new Map<string, { amount: Ore; bills: Ore }>();
  const add = (id: string, v: Ore, bill: boolean) => {
    const c = map.get(id) ?? { amount: 0, bills: 0 };
    c.amount += v; if (bill) c.bills += v;
    map.set(id, c);
  };
  for (const o of occurrences(d.bills, recs, from, to, today)) if (o.bill.kind === 'bill' && o.status !== 'skipped') add(o.bill.category, o.mine, true);
  for (const t of d.txns) if (!t.deletedAt && t.kind === 'expense' && t.date >= from && t.date <= to) add(t.category, mineOf(t), false);
  return [...map].map(([id, v]) => ({ id, ...v })).filter((x) => x.amount > 0).sort((a, b) => b.amount - a.amount);
}

/** Paid amounts over time, used to spot price rises. */
export function priceHistory(bill: Bill, recs: RecMap): { date: ISO; amount: Ore }[] {
  const out: { date: ISO; amount: Ore }[] = [];
  for (const r of recsOf(recs, bill.id)) {
    if (r.status === 'paid' && r.amount && !r.approx) out.push({ date: r.due || r.nominal, amount: r.amount });
  }
  return out.sort((a, b) => a.date.localeCompare(b.date));
}

/** The latest payment next to the one for the same month a year earlier. */
export function sameMonthLastYear(bill: Bill, recs: RecMap): { now: { date: ISO; amount: Ore }; then: { date: ISO; amount: Ore } } | null {
  const h = priceHistory(bill, recs);
  for (const now of h.slice(-3).reverse()) {
    const key = addMonthKey(now.date.slice(0, 7), -12), then = h.find((x) => x.date.slice(0, 7) === key);
    if (then) return { now, then };
  }
  return null;
}

/**
 * How much to move to a separate bill account every month so that it never runs dry,
 * including the yearly bills. `buffer` is what must be there from the start.
 */
export function billAccount(d: Data, recs: RecMap, today: ISO): { monthly: Ore; buffer: Ore; count: number } {
  const live = d.bills.filter((b) => b.kind === 'bill' && !b.deletedAt && !b.paused);
  const yearly = sum(live, (b) => yearlyCost(b, today));
  const monthly = Math.ceil(yearly / 12 / 1000) * 1000;
  let bal = 0, low = 0;
  const events = occurrences(live, recs, today, addDays(today, 365), today).filter((o) => o.status !== 'paid' && o.status !== 'skipped');
  let paidIn = 0;
  for (const o of events) {
    const deposits = Math.floor(diffDays(today, o.due) / 30.44);
    while (paidIn < deposits) { bal += monthly; paidIn++; }
    bal -= o.left;
    low = Math.min(low, bal);
  }
  return { monthly, buffer: Math.ceil(-low / 1000) * 1000, count: live.filter((b) => timesPerYear(currentTerm(b, today).unit, currentTerm(b, today).every) > 0).length };
}

/** Bills others owe me for: paid, shared and not yet settled. */
export function owedToMe(d: Data, recs: RecMap, today: ISO): { occ: Occ; amount: Ore }[] {
  const shared = d.bills.filter((b) => b.kind === 'bill' && !b.deletedAt && b.share < 100 && b.payer !== 'other');
  if (!shared.length) return [];
  const first = shared.reduce((a, b) => (b.terms[0].start < a ? b.terms[0].start : a), today);
  return occurrences(shared, recs, first, addDays(today, 60), today)
    .filter((o) => o.status === 'paid' && !o.rec?.settledOn && o.amount - o.mine > 0)
    .map((occ) => ({ occ, amount: occ.amount - occ.mine }));
}

/** My parts of bills someone else pays, due now or soon and not yet sent. */
export function iOwe(d: Data, recs: RecMap, today: ISO): Occ[] {
  const list = d.bills.filter((b) => b.kind === 'bill' && !b.deletedAt && !b.paused && b.payer === 'other');
  if (!list.length) return [];
  const first = list.reduce((a, b) => (b.terms[0].start < a ? b.terms[0].start : a), today);
  return occurrences(list, recs, first, addDays(today, 31), today, d.settings.soonDays).filter((o) => o.status === 'overdue' || o.status === 'soon');
}

/** What the user buys most often lately, for one-tap entry. */
export function frequentBuys(d: Data, today: ISO, max = 6): { text: string; category: string }[] {
  const seen = new Map<string, { text: string; category: string; n: number; last: ISO }>();
  for (const t of d.txns) {
    if (t.deletedAt || t.kind !== 'expense' || !t.text || diffDays(t.date, today) > 120) continue;
    const k = t.text.toLowerCase(), old = seen.get(k);
    if (!old) seen.set(k, { text: t.text, category: t.category, n: 1, last: t.date });
    else { old.n++; if (t.date >= old.last) { old.last = t.date; old.category = t.category; } }
  }
  return [...seen.values()].filter((x) => x.n > 1).sort((a, b) => b.n - a.n || b.last.localeCompare(a.last)).slice(0, max).map(({ text, category }) => ({ text, category }));
}

/** One thing not yet squared between me and someone else. Positive: they owe me. */
export interface Debt { key: string; who: string; name: string; date: ISO; amount: Ore; occ?: Occ; txn?: Txn }

export function openDebts(d: Data, recs: RecMap, today: ISO): Debt[] {
  const out: Debt[] = [
    ...owedToMe(d, recs, today).map(({ occ, amount }) => ({ key: occ.id, who: occ.bill.shareWith, name: occ.bill.name, date: occ.due, amount, occ })),
    ...iOwe(d, recs, today).map((occ) => ({ key: occ.id, who: occ.bill.shareWith, name: occ.bill.name, date: occ.due, amount: -occ.left, occ })),
  ];
  for (const t of d.txns) {
    if (t.deletedAt || t.kind !== 'expense' || (t.share ?? 100) >= 100 || t.settledOn) continue;
    const amount = t.payer === 'other' ? -mineOf(t) : theirsOf(t);
    if (amount) out.push({ key: t.id, who: t.shareWith ?? '', name: t.text || 'Köp', date: t.date, amount, txn: t });
  }
  return out.sort((a, b) => a.date.localeCompare(b.date));
}

/** What is left of a loan today: from the linked bill's payments, or by the calendar. */
export function loanLeft(l: Loan, d: Data, recs: RecMap, today: ISO): Ore {
  if (!l.billId || !d.bills.some((b) => b.id === l.billId && !b.deletedAt)) return balanceNow(l, today);
  const paid = recsOf(recs, l.billId).filter((r) => r.status === 'paid' && r.paidOn && r.paidOn <= today && (r.paidOn > l.asOf || (r.paidOn === l.asOf && !!l.at && r.updatedAt > l.at)));
  return balanceAfter(l, paid.map((r) => ({ date: r.paidOn!, amount: r.amount ?? l.payment })));
}

export interface YearReview {
  year: string; count: number; billTotal: Ore; onTime: number | null; spent: Ore; income: Ore; saved: Ore;
  biggest: { name: string; id: string; amount: Ore } | null;
  dearest: { key: MonthKey; amount: Ore } | null; cheapest: { key: MonthKey; amount: Ore } | null;
  raises: { name: string; id: string; from: Ore; to: Ore }[]; categories: { id: string; amount: Ore }[];
}

/** One calendar year, counted on what was actually paid. */
export function yearReview(d: Data, recs: RecMap, year: string, today: ISO): YearReview {
  const from = `${year}-01-01`, to = `${year}-12-31`;
  const paid = occurrences(d.bills, recs, from, to, today).filter((o) => o.status === 'paid');
  const bills = paid.filter((o) => o.bill.kind === 'bill');
  const tx = d.txns.filter((t) => !t.deletedAt && t.date >= from && t.date <= to);
  const per = new Map<string, { name: string; amount: Ore }>(), months = new Map<MonthKey, Ore>(), cats = new Map<string, Ore>();
  const add = <K>(m: Map<K, Ore>, k: K, v: Ore) => m.set(k, (m.get(k) ?? 0) + v);
  for (const o of bills) {
    per.set(o.bill.id, { name: o.bill.name, amount: (per.get(o.bill.id)?.amount ?? 0) + o.mine });
    add(months, o.due.slice(0, 7), o.mine); add(cats, o.bill.category, o.mine);
  }
  for (const t of tx) if (t.kind === 'expense') { add(months, t.date.slice(0, 7), mineOf(t)); add(cats, t.category, mineOf(t)); }
  const top = [...per].sort((a, b) => b[1].amount - a[1].amount)[0];
  // The month in progress would always look cheapest.
  const full = [...months].filter(([k]) => k < today.slice(0, 7) || year < today.slice(0, 4)).sort((a, b) => b[1] - a[1]);
  const byHand = bills.filter((o) => !o.rec?.auto && o.rec?.paidOn);
  const raises = d.bills.filter((b) => b.kind === 'bill' && !b.deletedAt && !b.variable).flatMap((b) => {
    const h = priceHistory(b, recs).filter((x) => x.date >= from && x.date <= to);
    return h.length > 1 && h[h.length - 1].amount > h[0].amount ? [{ name: b.name, id: b.id, from: h[0].amount, to: h[h.length - 1].amount }] : [];
  }).sort((a, b) => b.to - b.from - (a.to - a.from));
  return {
    year, count: bills.length, billTotal: sum(bills, (o) => o.mine),
    onTime: byHand.length ? byHand.filter((o) => o.rec!.paidOn! <= bankDayOnOrAfter(o.due)).length / byHand.length : null,
    spent: sum(tx.filter((t) => t.kind === 'expense'), mineOf), income: sum(paid.filter((o) => o.bill.kind === 'income'), (o) => o.mine) + sum(tx.filter((t) => t.kind === 'income'), (t) => t.amount),
    saved: sum(d.goals.filter((g) => !g.deletedAt), (g) => sum(g.deposits.filter((x) => x.date >= from && x.date <= to), (x) => x.amount)),
    biggest: top ? { id: top[0], ...top[1] } : null,
    dearest: full.length > 1 ? { key: full[0][0], amount: full[0][1] } : null, cheapest: full.length > 1 ? { key: full[full.length - 1][0], amount: full[full.length - 1][1] } : null,
    raises, categories: [...cats].map(([id, amount]) => ({ id, amount })).sort((a, b) => b.amount - a.amount),
  };
}

/** Spending so far this month against the same number of days last month. */
export function pace(d: Data, today: ISO): { category: string; now: Ore; before: Ore } | null {
  const s = d.settings, key = periodOf(today, s.periodDay), a = periodRange(key, s.periodDay).from, b = periodRange(addMonthKey(key, -1), s.periodDay).from;
  const days = diffDays(a, today);
  if (days < 7) return null;
  const until = addDays(b, days), now = new Map<string, Ore>(), before = new Map<string, Ore>();
  for (const t of d.txns) {
    if (t.deletedAt || t.kind !== 'expense') continue;
    if (t.date >= a && t.date <= today) now.set(t.category, (now.get(t.category) ?? 0) + mineOf(t));
    else if (t.date >= b && t.date <= until) before.set(t.category, (before.get(t.category) ?? 0) + mineOf(t));
  }
  let best: { category: string; now: Ore; before: Ore } | null = null;
  for (const [category, was] of before) {
    const n = now.get(category) ?? 0, diff = Math.abs(n - was);
    if (was > 0 && diff >= 30_000 && diff / was >= 0.25 && (!best || diff > Math.abs(best.now - best.before))) best = { category, now: n, before: was };
  }
  return best;
}

export interface Insight { id: string; tone: 'bad' | 'warn' | 'good' | 'info'; title: string; body: string; go?: string }

export interface InsightText { kr: (o: Ore) => string; date: (d: ISO) => string }

export function insights(d: Data, recs: RecMap, today: ISO, t: InsightText): Insight[] {
  const out: Insight[] = [];
  const live = d.bills.filter((b) => b.kind === 'bill' && !b.deletedAt && !b.paused);

  const fc = forecast(d, recs, today, 45);
  if (fc && fc.low.balance < d.settings.floor) {
    out.push({ id: 'low', tone: 'bad', title: `Kontot är nere på ${t.kr(Math.round(fc.low.balance / 100) * 100)} ${t.date(fc.low.date)}`,
      body: d.settings.floor > 0 ? `Det är under din gräns på ${t.kr(d.settings.floor)}.` : 'Räkna med att flytta en räkning eller föra över pengar innan dess.', go: 'analys' });
  }
  for (const b of live) {
    const h = priceHistory(b, recs);
    if (h.length >= 2 && !b.variable) {
      const last = h[h.length - 1], prev = h[h.length - 2];
      if (last.amount > prev.amount * 1.02 && diffDays(last.date, today) < 60) {
        const times = timesPerYear(currentTerm(b, today).unit, currentTerm(b, today).every);
        const extra = times ? ` Det blir ${t.kr(Math.round((last.amount - prev.amount) * times / 100) * 100)} mer per år.` : '';
        out.push({ id: 'price-' + b.id, tone: 'warn', title: `${b.name} har höjts`, body: `Från ${t.kr(prev.amount)} till ${t.kr(last.amount)}.${extra}`, go: 'bill/' + b.id });
      }
    }
    if (h.length >= 4 && b.variable) {
      const last = h[h.length - 1], before = h.slice(-7, -1);
      const avg = sum(before, (x) => x.amount) / before.length;
      if (last.amount > avg * 1.3 && diffDays(last.date, today) < 40) {
        out.push({ id: 'spike-' + b.id, tone: 'warn', title: `${b.name} var högre än vanligt`, body: `${t.kr(last.amount)} mot ${t.kr(Math.round(avg / 100) * 100)} i snitt.`, go: 'bill/' + b.id });
      }
    }
    const soon = b.terms.findIndex((x) => x.start > today && diffDays(today, x.start) <= 45);
    if (soon > 0 && b.terms[soon].amount !== b.terms[soon - 1].amount) {
      const was = cashPart(b, b.terms[soon - 1].amount), will = cashPart(b, b.terms[soon].amount), up = will > was, times = timesPerYear(b.terms[soon].unit, b.terms[soon].every);
      out.push({ id: 'soon-' + b.id, tone: up ? 'warn' : 'good', title: `${b.name} ${up ? 'höjs' : 'sänks'} ${t.date(b.terms[soon].start)}`, body: `Från ${t.kr(was)} till ${t.kr(will)}. Det blir ${t.kr(Math.round(Math.abs(will - was) * times / 100) * 100)} ${up ? 'mer' : 'mindre'} per år.${up && b.subscription ? ' Säg upp innan dess om du inte vill betala det.' : ''}`, go: 'bill/' + b.id });
    }
    // The last week has its own question at the top of the start page.
    if (b.trial && diffDays(today, b.trial) > 7 && !(b.end && b.end <= b.trial)) {
      const term = currentTerm(b, addDays(b.trial, 1));
      out.push({ id: 'trial-' + b.id, tone: 'info', title: `${b.name} är gratis till ${t.date(b.trial)}`, body: `Sedan kostar det ${t.kr(cashPart(b, term.amount))}. Säg upp innan dess om du inte vill ha kvar det.`, go: 'bill/' + b.id });
    }
    const guess = recsOf(recs, b.id).filter((r) => r.approx && r.status === 'paid').sort((x, y) => y.nominal.localeCompare(x.nominal))[0];
    if (guess && diffDays(guess.nominal, today) < 60) {
      out.push({ id: 'approx-' + guess.id, tone: 'info', title: `Vad drogs för ${b.name}?`, body: `Appen räknar med ${t.kr(guess.amount ?? 0)} ${t.date(guess.paidOn ?? guess.nominal)}. Skriv in rätt belopp när du vet.`, go: 'bill/' + b.id });
    }
    if (b.bindingUntil) {
      const days = diffDays(today, b.bindingUntil);
      const notice = (b.noticeMonths ?? 0) * 30;
      if (days >= 0 && days - notice <= 30) {
        out.push({ id: 'bind-' + b.id, tone: 'info', title: `${b.name}: bindningstiden går ut ${t.date(b.bindingUntil)}`,
          body: b.noticeMonths ? `Uppsägningstiden är ${b.noticeMonths} mån. Bestäm dig nu om du vill byta.` : 'Jämför priser innan dess.', go: 'bill/' + b.id });
      }
    }
  }
  // Large and rare bills hurt because nobody sees them coming.
  for (const o of occurrences(live, recs, addDays(today, 15), addDays(today, 75), today)) {
    const term = currentTerm(o.bill, o.nominal);
    if (o.status === 'paid' || o.status === 'skipped' || timesPerYear(term.unit, term.every) > 4 || o.amount < 50_000) continue;
    const weeks = Math.max(1, Math.floor(diffDays(today, o.payBy) / 7));
    out.push({ id: 'rare-' + o.id, tone: 'info', title: `${o.bill.name} på ${t.kr(o.amount)} kommer ${t.date(o.due)}`, body: `Lägg undan ${t.kr(Math.ceil(o.mine / weeks / 100) * 100)} i veckan så är den täckt.`, go: 'bill/' + o.bill.id });
  }
  const open = new Map<string, { net: Ore; n: number }>();
  for (const x of openDebts(d, recs, today)) { const o = open.get(x.who) ?? { net: 0, n: 0 }; open.set(x.who, { net: o.net + x.amount, n: o.n + 1 }); }
  for (const [who, o] of open) {
    if (o.net <= 0) continue; // my own debts are already in the list of bills to pay
    out.push({ id: 'owed-' + who, tone: 'info', title: `${who || 'Den andra'} är skyldig dig ${t.kr(o.net)}`, body: `Räknat på ${o.n} ${o.n === 1 ? 'delad post' : 'delade poster'} som inte är uppgjorda.`, go: 'mer/delat' });
  }
  for (const x of d.txns) {
    if (x.deletedAt) continue;
    const name = x.text || 'Köpet';
    if (x.returnBy && diffDays(today, x.returnBy) >= 0 && diffDays(today, x.returnBy) <= 5) out.push({ id: 'return-' + x.id, tone: 'warn', title: `Öppet köp går ut ${t.date(x.returnBy)}`, body: `${name}, ${t.kr(x.amount)}. Lämna tillbaka innan dess om du ångrar dig.`, go: 'mer/kvitton' });
    if (x.warrantyUntil && diffDays(today, x.warrantyUntil) >= 0 && diffDays(today, x.warrantyUntil) <= 30) out.push({ id: 'warranty-' + x.id, tone: 'info', title: `Garantin går ut ${t.date(x.warrantyUntil)}`, body: `${name}. Kolla att allt fungerar.`, go: 'mer/kvitton' });
  }
  for (const b of d.budgets) {
    if (b.deletedAt || !b.amount) continue;
    const key = periodOf(today, d.settings.periodDay);
    const { from, to } = periodRange(key, d.settings.periodDay);
    const used = sum(d.txns.filter((x) => !x.deletedAt && x.kind === 'expense' && x.category === b.id && x.date >= from && x.date <= to), mineOf);
    if (used > b.amount) out.push({ id: 'budget-' + b.id, tone: 'warn', title: `Budgeten för ${categoryOf(b.id, d.settings.categories).name.toLowerCase()} är slut`, body: `${t.kr(used)} av ${t.kr(b.amount)}.`, go: 'mer/budget' });
  }
  const twice = findDuplicates(d, recs, today, 100);
  if (twice.length) out.push({ id: 'twice', tone: 'warn', title: twice.length === 1 ? 'Ett köp finns två gånger' : `${twice.length} köp finns två gånger`, body: `${t.kr(sum(twice, (x) => x.extra.amount))} räknas dubbelt. Tryck för att rätta.`, go: 'mer/utgifter' });
  const p = pace(d, today);
  if (p) {
    const less = p.now < p.before, name = categoryOf(p.category, d.settings.categories).name.toLowerCase();
    out.push({ id: 'pace', tone: less ? 'good' : 'info', title: `${t.kr(Math.round(Math.abs(p.now - p.before) / 100) * 100)} ${less ? 'mindre' : 'mer'} på ${name} än förra månaden`, body: 'Jämfört med samma tid då.', go: 'mer/utgifter' });
  }
  const rank = { bad: 0, warn: 1, info: 2, good: 3 };
  return out.sort((a, b) => rank[a.tone] - rank[b.tone]);
}

/** Going to the same shop once a month is a habit, not a bill, unless the amount is always the same. */
const HABITS = new Set(['mat', 'noje', 'halsa', 'klader', 'hem', 'teknik']);

/** Payments that come back every month, in a bank file and among earlier purchases, without a bill of their own. */
export function findUnlisted(d: Data, today: ISO, rows: BankRow[] = []): Recurring[] {
  const inFile = new Set(rows.map((r) => r.hash));
  const saved = d.txns.filter((t) => !t.deletedAt && t.text && !(t.hash && inFile.has(t.hash))).map((t) => ({ date: t.date, amount: t.kind === 'expense' ? -t.amount : t.amount, text: t.text, hash: t.hash, txn: t.id }));
  // One salary is enough: a new employer or another wording must not suggest a second one.
  const paid = d.bills.some((b) => !b.deletedAt && !b.paused && b.kind === 'income' && b.category === 'lon');
  return findRecurring([...rows, ...saved], d.bills.filter((b) => !b.deletedAt).map((b) => b.name), today)
    .filter((r) => !(r.income && paid && guessIncome(r.text) === 'lon'))
    .filter((r) => r.income || !(r.varies && HABITS.has(guessCategory(r.text, d.settings.rules)?.category ?? '')));
}
