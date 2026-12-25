import { addDays, addMonthKey, addMonths, monthOf, parts, make, type ISO, type MonthKey } from './dates.ts';

/**
 * A "money month". With day 1 it is the calendar month. With payday on the 25th,
 * the period 25 Dec – 24 Jan is called January, because December's salary pays for it.
 */
export function periodRange(key: MonthKey, startDay: number): { from: ISO; to: ISO } {
  const first = key + '-01';
  if (startDay <= 1) return { from: first, to: addDays(addMonths(first, 1), -1) };
  const [y, m] = parts(first);
  const here = make(y, m, startDay);
  const from = startDay > 15 ? addMonths(here, -1) : here;
  return { from, to: addDays(addMonths(from, 1), -1) };
}

export function periodOf(date: ISO, startDay: number): MonthKey {
  const key = monthOf(date);
  if (startDay <= 1) return key;
  const day = Number(date.slice(8, 10));
  if (startDay > 15) return day >= startDay ? addMonthKey(key, 1) : key;
  return day >= startDay ? key : addMonthKey(key, -1);
}
