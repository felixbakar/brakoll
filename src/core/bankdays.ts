import { addDays, make, toNum, fromNum, weekday, type ISO } from './dates.ts';

/** Anonymous Gregorian algorithm. */
export function easterSunday(year: number): ISO {
  const a = year % 19, b = Math.floor(year / 100), c = year % 100;
  const d = Math.floor(b / 4), e = b % 4, f = Math.floor((b + 8) / 25);
  const g = Math.floor((b - f + 1) / 3), h = (19 * a + b - d - g + 15) % 30;
  const i = Math.floor(c / 4), k = c % 4, l = (32 + 2 * e + 2 * i - h - k) % 7;
  const m = Math.floor((a + 11 * h + 22 * l) / 451);
  const month = Math.floor((h + l - 7 * m + 114) / 31);
  return make(year, month, ((h + l - 7 * m + 114) % 31) + 1);
}

const cache = new Map<number, Map<ISO, string>>();

/** Days other than weekends when Swedish banks do not move money. */
export function bankHolidays(year: number): Map<ISO, string> {
  const hit = cache.get(year);
  if (hit) return hit;
  const easter = easterSunday(year);
  let midsummerEve = make(year, 6, 19);
  while (weekday(midsummerEve) !== 5) midsummerEve = addDays(midsummerEve, 1);
  const map = new Map<ISO, string>([
    [make(year, 1, 1), 'Nyårsdagen'],
    [make(year, 1, 6), 'Trettondedag jul'],
    [addDays(easter, -2), 'Långfredagen'],
    [addDays(easter, 1), 'Annandag påsk'],
    [make(year, 5, 1), 'Första maj'],
    [addDays(easter, 39), 'Kristi himmelsfärdsdag'],
    [make(year, 6, 6), 'Nationaldagen'],
    [midsummerEve, 'Midsommarafton'],
    [make(year, 12, 24), 'Julafton'],
    [make(year, 12, 25), 'Juldagen'],
    [make(year, 12, 26), 'Annandag jul'],
    [make(year, 12, 31), 'Nyårsafton'],
  ]);
  cache.set(year, map);
  return map;
}

export function holidayName(iso: ISO): string | null {
  return bankHolidays(Number(iso.slice(0, 4))).get(iso) ?? null;
}
const known = new Map<ISO, boolean>();
export function isBankDay(iso: ISO): boolean {
  let v = known.get(iso);
  if (v === undefined) { v = weekday(iso) <= 5 && !holidayName(iso); known.set(iso, v); }
  return v;
}
/** The day itself when it is a bank day, otherwise the next one. */
export function bankDayOnOrAfter(iso: ISO): ISO {
  let n = toNum(iso);
  while (!isBankDay(fromNum(n))) n++;
  return fromNum(n);
}
/** The day itself when it is a bank day, otherwise the one before. */
export function bankDayOnOrBefore(iso: ISO): ISO {
  let n = toNum(iso);
  while (!isBankDay(fromNum(n))) n--;
  return fromNum(n);
}
