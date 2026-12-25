import { addMonthKey, addMonths, diffDays, monthOf, type ISO, type MonthKey } from './dates.ts';
import type { Ore } from './money.ts';
import type { Loan } from './types.ts';

/** The balance after the payments that should have been made since it was typed in. */
export function balanceNow(l: Loan, today: ISO): Ore {
  let bal = l.balance;
  for (let i = 1; bal > 0 && i < 1200 && addMonths(l.asOf, i) <= today; i++) bal = Math.max(0, bal + Math.round(bal * l.rate / 100 / 12) + l.fee - l.payment);
  return bal;
}

/** The balance after the payments that really were made, with interest by the day between them. */
export function balanceAfter(l: Loan, payments: { date: ISO; amount: Ore }[]): Ore {
  let bal = l.balance, last = l.asOf;
  for (const p of [...payments].sort((a, b) => a.date.localeCompare(b.date))) {
    if (bal <= 0) return 0;
    bal = Math.max(0, bal + Math.round((bal * l.rate * Math.max(0, diffDays(last, p.date))) / 36_500) + l.fee - p.amount);
    last = p.date;
  }
  return bal;
}

export interface PlanLoan { id: string; name: string; months: number; interest: Ore; doneKey: MonthKey }
export interface Plan { months: number; interest: Ore; loans: PlanLoan[]; curve: Ore[]; possible: boolean }

export type Strategy = 'avalanche' | 'snowball';

const LIMIT = 600;

/**
 * Pays every loan its normal amount each month and puts `extra`, plus whatever finished
 * loans used to cost, on one loan at a time: highest rate first, or smallest first.
 */
export function payoffPlan(loans: Loan[], extra: Ore, strategy: Strategy, today: ISO): Plan {
  const left = loans.filter((l) => !l.deletedAt).map((l) => ({ l, bal: balanceNow(l, today), interest: 0, months: 0 })).filter((x) => x.bal > 0);
  const budget = left.reduce((a, x) => a + x.l.payment, 0) + extra;
  const curve: Ore[] = [left.reduce((a, x) => a + x.bal, 0)];
  let month = 0;
  const start = monthOf(today);
  while (left.some((x) => x.bal > 0) && month < LIMIT) {
    month++;
    let pool = budget;
    for (const x of left) {
      if (x.bal <= 0) continue;
      const i = Math.round(x.bal * x.l.rate / 100 / 12);
      x.interest += i + x.l.fee;
      x.bal += i + x.l.fee;
      const pay = Math.min(x.bal, x.l.payment);
      x.bal -= pay; pool -= pay;
      if (x.bal <= 0) x.months = month;
    }
    const order = left.filter((x) => x.bal > 0).sort((a, b) => strategy === 'avalanche' ? b.l.rate - a.l.rate || a.bal - b.bal : a.bal - b.bal || b.l.rate - a.l.rate);
    // Without extra money every loan simply follows its own plan.
    if (extra > 0) for (const x of order) {
      if (pool <= 0) break;
      const pay = Math.min(x.bal, pool);
      x.bal -= pay; pool -= pay;
      if (x.bal <= 0) x.months = month;
    }
    curve.push(left.reduce((a, x) => a + Math.max(0, x.bal), 0));
    if (curve.length > 24 && curve[curve.length - 1] >= curve[curve.length - 13]) break; // never gets paid off
  }
  const possible = left.every((x) => x.bal <= 0);
  return {
    months: month, interest: left.reduce((a, x) => a + x.interest, 0), curve, possible,
    loans: left.map((x) => ({ id: x.l.id, name: x.l.name, months: x.months || month, interest: x.interest, doneKey: addMonthKey(start, x.months || month) })),
  };
}

export function describeMonths(n: number): string {
  const y = Math.floor(n / 12), m = n % 12;
  if (!y) return `${m} mån`;
  return m ? `${y} år ${m} mån` : `${y} år`;
}
