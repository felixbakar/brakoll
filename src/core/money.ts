/** All amounts are integers in öre, so sums never drift the way floats do. */
export type Ore = number;

const NBSP = '\u00a0';
const MINUS = '\u2212';

function groupThousands(digits: string): string {
  return digits.replace(/\B(?=(\d{3})+(?!\d))/g, NBSP);
}

/** "8 432" or "749,50". Decimals only appear when they carry information. */
export function formatNumber(ore: Ore): string {
  const abs = Math.abs(Math.round(ore));
  const kr = Math.floor(abs / 100);
  const rest = abs % 100;
  const body = groupThousands(String(kr)) + (rest ? ',' + String(rest).padStart(2, '0') : '');
  return (ore < 0 && abs > 0 ? MINUS : '') + body;
}

export function formatKr(ore: Ore): string {
  return formatNumber(ore) + NBSP + 'kr';
}

/** Whole kronor, for headlines and charts. */
export function formatKrRounded(ore: Ore): string {
  return formatKr(Math.round(ore / 100) * 100);
}

export function formatSigned(ore: Ore): string {
  return (ore > 0 ? '+' : '') + formatKr(ore);
}

/** Value for a text field: "749,50" without thousand separators. */
export function toInput(ore: Ore | null | undefined): string {
  if (ore === null || ore === undefined) return '';
  return formatNumber(ore).split(NBSP).join('').replace(MINUS, '-');
}

/**
 * Reads what people and banks actually write: "1 234,50", "1.234,50", "1234.5",
 * "749:-", "749 kr", "-120", "120,00-". Returns null when it is not an amount.
 */
export function parseAmount(input: string): Ore | null {
  let s = String(input).trim().toLowerCase();
  if (!s) return null;
  s = s.replace(/[\u2212\u2013]/g, '-').replace(/(kr|sek|kronor)\.?/g, '').replace(/:-+$/, '').replace(/[\s\u00a0\u202f']/g, '');
  let negative = false;
  if (s.startsWith('-')) { negative = true; s = s.slice(1); }
  else if (s.startsWith('+')) s = s.slice(1);
  if (s.endsWith('-')) { negative = true; s = s.slice(0, -1); }
  if (!/^\d[\d.,:]*$/.test(s)) return null;
  const lastSep = Math.max(s.lastIndexOf(','), s.lastIndexOf('.'), s.lastIndexOf(':'));
  let whole = s;
  let dec = '';
  if (lastSep >= 0) {
    const tail = s.slice(lastSep + 1);
    const sep = s[lastSep];
    const sameSepCount = s.split(sep).length - 1;
    // Three digits after a lone "." is a thousand separator in Swedish text ("1.234").
    const isThousands = tail.length === 3 && (sep === '.' || sameSepCount > 1);
    if (!isThousands) {
      if (tail.length > 2 && !/^0+$/.test(tail.slice(2))) return null;
      whole = s.slice(0, lastSep);
      dec = tail.slice(0, 2);
    }
  }
  whole = whole.replace(/[.,:]/g, '');
  if (!/^\d+$/.test(whole) || !/^\d*$/.test(dec)) return null;
  const value = Number(whole) * 100 + Number((dec + '00').slice(0, 2));
  if (!Number.isSafeInteger(value) || value > 1e13) return null;
  return negative ? -value : value;
}

export function shareOf(ore: Ore, percent: number): Ore {
  return Math.round((ore * percent) / 100);
}

/** "1 räkning", "2 räkningar". */
export const many = (n: number, one: string, more: string): string => `${n} ${n === 1 ? one : more}`;
