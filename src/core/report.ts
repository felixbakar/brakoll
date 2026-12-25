import { occurrences, type Occ, type RecMap } from './bills.ts';
import { addDays, addMonthKey, diffDays, type ISO, type MonthKey } from './dates.ts';
import { byCategory, mineOf, priceHistory, summarize, type PeriodSummary } from './economy.ts';
import type { Ore } from './money.ts';
import { periodRange } from './period.ts';
import type { Data, Txn } from './types.ts';

export interface Report {
  sum: PeriodSummary;
  /** The same figures for the month before, or null when nothing was logged then. */
  before: PeriodSummary | null;
  /** Everything that came in, and everything it went to. */
  income: Ore; cost: Ore; saved: Ore; over: Ore;
  /** Categories that changed most since the month before. Positive: more expensive now. */
  changes: { id: string; now: Ore; diff: Ore }[];
  top: Txn[];
  /** Days without a single purchase, and how many days that is out of. */
  quiet: { free: number; of: number } | null;
  late: Occ[];
  raises: { id: string; name: string; from: Ore; to: Ore }[];
}

const saving = (d: Data, from: ISO, to: ISO): Ore => d.goals.filter((g) => !g.deletedAt).flatMap((g) => g.deposits).filter((x) => x.date >= from && x.date <= to).reduce((a, x) => a + x.amount, 0);

/** One month told in plain figures: what came in, where it went and what changed. */
export function monthReport(d: Data, recs: RecMap, key: MonthKey, today: ISO): Report {
  const sum = summarize(d, recs, key, today), prev = summarize(d, recs, addMonthKey(key, -1), today), { from, to } = periodRange(key, d.settings.periodDay);
  const hasPrev = prev.myBills + prev.spent > 0, end = to < today ? to : today;
  const txns = d.txns.filter((t) => !t.deletedAt && t.kind === 'expense' && t.date >= from && t.date <= to);
  const income = sum.income + sum.extraIncome, cost = sum.myBills + sum.spent;
  // A month that is still going counts what is planned, like the start page does.
  const saved = Math.max(saving(d, from, to), to >= today && from <= today ? sum.saving : 0);
  const now = new Map(byCategory(d, recs, from, to, today).map((x) => [x.id, x.amount])), was = new Map(hasPrev ? byCategory(d, recs, prev.from, prev.to, today).map((x) => [x.id, x.amount]) : []);
  const changes = hasPrev ? [...new Set([...now.keys(), ...was.keys()])].map((id) => ({ id, now: now.get(id) ?? 0, diff: (now.get(id) ?? 0) - (was.get(id) ?? 0) })).filter((x) => Math.abs(x.diff) >= 5000).sort((a, b) => Math.abs(b.diff) - Math.abs(a.diff)).slice(0, 5) : [];
  const days = end >= from ? diffDays(from, end) + 1 : 0, busy = new Set(txns.filter((t) => t.date <= end).map((t) => t.date)).size;
  const paid = occurrences(d.bills.filter((b) => b.kind === 'bill'), recs, from, to, today).filter((o) => o.status === 'paid');
  return {
    sum, before: hasPrev ? prev : null, income, cost, saved, over: income - cost - saved, changes,
    top: [...txns].sort((a, b) => mineOf(b) - mineOf(a)).slice(0, 5),
    quiet: txns.length >= 3 ? { free: days - busy, of: days } : null,
    // Weekends push the draw day, so a few days late is not late.
    late: paid.filter((o) => !!o.rec?.paidOn && !o.rec.auto && o.rec.paidOn > addDays(o.due, 4)),
    raises: d.bills.filter((b) => !b.deletedAt && b.kind === 'bill' && !b.variable).flatMap((b) => {
      const h = priceHistory(b, recs), i = h.findIndex((x) => x.date >= from && x.date <= to);
      return i > 0 && h[i].amount > h[i - 1].amount * 1.02 ? [{ id: b.id, name: b.name, from: h[i - 1].amount, to: h[i].amount }] : [];
    }),
  };
}

/** The month that just ended, for the first week of a new one, when there is enough to tell. */
export function freshReport(d: Data, recs: RecMap, now: MonthKey, today: ISO): MonthKey | null {
  const { from } = periodRange(now, d.settings.periodDay), key = addMonthKey(now, -1);
  if (diffDays(from, today) > 6) return null;
  const s = summarize(d, recs, key, today);
  return s.paidCount + d.txns.filter((t) => !t.deletedAt && t.date >= s.from && t.date <= s.to).length >= 3 ? key : null;
}
