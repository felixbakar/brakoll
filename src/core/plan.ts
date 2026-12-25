import { occurrences, overdue, type Occ, type RecMap } from './bills.ts';
import { addDays, addMonthKey, addMonths, diffDays, type ISO } from './dates.ts';
import { everydaySpend, goalSaved, mineOf } from './economy.ts';
import type { Ore } from './money.ts';
import { periodOf, periodRange } from './period.ts';
import type { Data, Goal } from './types.ts';

export interface PaydayPlan {
  /** When the money comes, and the last day it has to last. */
  from: ISO; to: ISO; days: number;
  income: Ore; bills: Occ[]; billSum: Ore;
  goals: { goal: Goal; amount: Ore; done: boolean }[];
  /** What is left to live on, per day, and what a day usually costs. */
  free: Ore; perDay: Ore; usual: Ore;
}

/**
 * What to do with the next salary: what the bills need until the one after, what goes to
 * savings and what a day may cost. For three days after payday it is still about that salary.
 */
export function paydayPlan(d: Data, recs: RecMap, today: ISO): PaydayPlan | null {
  const incomes = occurrences(d.bills.filter((b) => b.kind === 'income'), recs, addDays(today, -3), addMonths(today, 4), today).filter((o) => o.status !== 'skipped');
  if (!incomes.length) return null;
  // The largest one is the salary. Smaller ones that arrive in between are added to it.
  const main = incomes.reduce((a, o) => (o.amount > a.amount ? o : a)).bill.id, pays = incomes.filter((o) => o.bill.id === main);
  if (!pays.length) return null;
  const day = (o: Occ) => o.rec?.paidOn ?? o.payBy, from = day(pays[0]), next = pays[1] ? day(pays[1]) : addMonths(from, 1), to = addDays(next, -1);
  const income = incomes.filter((o) => day(o) >= from && day(o) <= to).reduce((a, o) => a + o.amount, 0);
  const late = from <= today ? overdue(d.bills, recs, today) : [];
  const bills = [...late, ...occurrences(d.bills.filter((b) => b.kind === 'bill'), recs, addDays(from, -7), addDays(to, 7), today).filter((o) => o.payBy >= from && o.payBy <= to && o.left > 0 && o.status !== 'overdue')];
  const billSum = bills.reduce((a, o) => a + o.left, 0);
  const goals = d.goals.filter((g) => !g.deletedAt && g.monthly > 0 && goalSaved(g) < g.target).map((goal) => {
    const amount = Math.min(goal.monthly, goal.target - goalSaved(goal));
    return { goal, amount, done: goal.deposits.some((x) => x.amount > 0 && x.date >= from && x.date <= to) };
  });
  const days = diffDays(from, to) + 1, free = income - billSum - goals.reduce((a, g) => a + g.amount, 0);
  return { from, to, days, income, bills, billSum, goals, free, perDay: Math.floor(free / days), usual: everydaySpend(d, today) };
}

/** A limit per category from what the last three full months cost, rounded to whole fifties. */
export function suggestBudgets(d: Data, today: ISO): { id: string; usual: Ore }[] {
  const now = periodOf(today, d.settings.periodDay), sums = new Map<string, Ore>(), months = new Set<string>();
  for (let n = 1; n <= 3; n++) {
    const key = addMonthKey(now, -n), { from, to } = periodRange(key, d.settings.periodDay);
    for (const t of d.txns) if (!t.deletedAt && t.kind === 'expense' && t.date >= from && t.date <= to) { months.add(key); sums.set(t.category, (sums.get(t.category) ?? 0) + mineOf(t)); }
  }
  return [...sums].map(([id, sum]) => ({ id, usual: Math.round(sum / Math.max(1, months.size)) })).filter((x) => x.usual >= 10_000).sort((a, b) => b.usual - a.usual);
}
export const roundLimit = (v: Ore): Ore => Math.max(5000, Math.ceil(v / 5000) * 5000);
