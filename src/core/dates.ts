/** Calendar dates as "YYYY-MM-DD" strings. No time zones, no Date arithmetic traps. */
export type ISO = string;
export type MonthKey = string; // "YYYY-MM"

const DAY_MS = 86_400_000;

export const MONTHS = ['januari', 'februari', 'mars', 'april', 'maj', 'juni', 'juli', 'augusti', 'september', 'oktober', 'november', 'december'];
export const MONTHS_SHORT = ['jan', 'feb', 'mars', 'apr', 'maj', 'juni', 'juli', 'aug', 'sep', 'okt', 'nov', 'dec'];
export const WEEKDAYS = ['måndag', 'tisdag', 'onsdag', 'torsdag', 'fredag', 'lördag', 'söndag'];
export const WEEKDAYS_SHORT = ['mån', 'tis', 'ons', 'tors', 'fre', 'lör', 'sön'];

export function make(y: number, m: number, d: number): ISO {
  return `${String(y).padStart(4, '0')}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
}
export function daysInMonth(y: number, m: number): number {
  return new Date(Date.UTC(y, m, 0)).getUTCDate();
}
export function parts(iso: ISO): [number, number, number] {
  return [Number(iso.slice(0, 4)), Number(iso.slice(5, 7)), Number(iso.slice(8, 10))];
}
export function isISO(v: unknown): v is ISO {
  if (typeof v !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(v)) return false;
  const [y, m, d] = parts(v);
  return y >= 1900 && y <= 2200 && m >= 1 && m <= 12 && d >= 1 && d <= daysInMonth(y, m);
}
export function toNum(iso: ISO): number {
  const [y, m, d] = parts(iso);
  return Math.round(Date.UTC(y, m - 1, d) / DAY_MS);
}
export function fromNum(n: number): ISO {
  return new Date(n * DAY_MS).toISOString().slice(0, 10);
}
export function addDays(iso: ISO, n: number): ISO {
  return fromNum(toNum(iso) + n);
}
export function diffDays(from: ISO, to: ISO): number {
  return toNum(to) - toNum(from);
}
/** Keeps the wanted day of month and clamps to shorter months: 31 Jan + 1 = 28 Feb. */
export function addMonths(iso: ISO, n: number, wantedDay?: number): ISO {
  const [y, m, d] = parts(iso);
  const total = y * 12 + (m - 1) + n;
  const ny = Math.floor(total / 12);
  const nm = (total % 12) + 1;
  return make(ny, nm, Math.min(wantedDay ?? d, daysInMonth(ny, nm)));
}
/** 1 = Monday … 7 = Sunday */
export function weekday(iso: ISO): number {
  return ((toNum(iso) + 3) % 7 + 7) % 7 + 1;
}
export function monthOf(iso: ISO): MonthKey {
  return iso.slice(0, 7);
}
export function addMonthKey(key: MonthKey, n: number): MonthKey {
  return addMonths(key + '-01', n).slice(0, 7);
}
export function isLastOfMonth(iso: ISO): boolean {
  const [y, m, d] = parts(iso);
  return d === daysInMonth(y, m);
}
/** The next date with that day of the month, today included. 31 means the last day. */
export function nextWithDay(day: number, today: ISO): ISO {
  for (let i = 0; ; i++) {
    const [y, m] = parts(addMonths(today.slice(0, 8) + '01', i));
    const d = make(y, m, Math.min(day, daysInMonth(y, m)));
    if (d >= today) return d;
  }
}
/** Swedish ordinals: 1:a, 2:a, 3:e … 21:a, 22:a, 31:a. */
export const nthDay = (d: number) => `${d}:${(d % 10 === 1 || d % 10 === 2) && d !== 11 && d !== 12 ? 'a' : 'e'}`;
export function localToday(now: Date = new Date()): ISO {
  return make(now.getFullYear(), now.getMonth() + 1, now.getDate());
}

export function monthName(key: MonthKey, today?: ISO): string {
  const name = MONTHS[Number(key.slice(5, 7)) - 1];
  return today && today.slice(0, 4) === key.slice(0, 4) ? name : `${name} ${key.slice(0, 4)}`;
}
/** "ons 30 dec", with the year only when the date is far enough away to be mistaken. */
export function formatDate(iso: ISO, today?: ISO): string {
  const [y, m, d] = parts(iso);
  const base = `${WEEKDAYS_SHORT[weekday(iso) - 1]} ${d} ${MONTHS_SHORT[m - 1]}`;
  return today && today.slice(0, 4) !== iso.slice(0, 4) && Math.abs(diffDays(today, iso)) > 180 ? `${base} ${y}` : base;
}
export function formatDateShort(iso: ISO): string {
  const [, m, d] = parts(iso);
  return `${d} ${MONTHS_SHORT[m - 1]}`;
}
/** "i dag", "i morgon", "på måndag", "om 12 dagar", "för 3 dagar sedan" */
export function relative(iso: ISO, today: ISO): string {
  const n = diffDays(today, iso);
  if (n === 0) return 'i dag';
  if (n === 1) return 'i morgon';
  if (n === -1) return 'i går';
  if (n > 1 && n < 7) return 'på ' + WEEKDAYS[weekday(iso) - 1];
  if (n > 0) return `om ${n} dagar`;
  return `för ${-n} dagar sedan`;
}
