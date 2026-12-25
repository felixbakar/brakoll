import { addDays, addMonths, daysInMonth, diffDays, make, parts, toNum, type ISO } from './dates.ts';
import type { Term, Unit } from './types.ts';

function nth(term: Term, k: number): ISO {
  if (term.unit === 'week') return addDays(term.start, 7 * term.every * k);
  const iso = addMonths(term.start, term.every * k, term.day ?? undefined);
  if (!term.eom) return iso;
  const [y, m] = parts(iso);
  return make(y, m, daysInMonth(y, m));
}

/** Every date the term produces inside [from, to]. */
export function termDates(term: Term, from: ISO, to: ISO): ISO[] {
  const last = term.until && term.until < to ? term.until : to;
  if (last < term.start || from > last) return [];
  if (term.unit === 'once') return term.start >= from && term.start <= last ? [term.start] : [];
  const every = Math.max(1, Math.floor(term.every));
  const t = { ...term, every };
  // Jump close to the window instead of walking from the beginning.
  let k = 0;
  if (from > term.start) {
    const days = diffDays(term.start, from);
    k = Math.max(0, Math.floor(days / (term.unit === 'week' ? 7 * every : 31 * every)) - 1);
  }
  const out: ISO[] = [];
  for (; ; k++) {
    const d = nth(t, k);
    if (d > last) break;
    if (d >= from) out.push(d);
  }
  return out;
}

export function timesPerYear(unit: Unit, every: number): number {
  if (unit === 'once') return 0;
  return unit === 'week' ? 365.25 / 7 / every : 12 / every;
}

export function describeRule(unit: Unit, every: number): string {
  if (unit === 'once') return 'En gång';
  if (unit === 'week') return every === 1 ? 'Varje vecka' : every === 2 ? 'Varannan vecka' : `Var ${every}:e vecka`;
  switch (every) {
    case 1: return 'Varje månad';
    case 2: return 'Varannan månad';
    case 3: return 'Varje kvartal';
    case 6: return 'Varje halvår';
    case 12: return 'Varje år';
    case 24: return 'Vartannat år';
    default: return `Var ${every}:e månad`;
  }
}

export function daysBetweenInclusive(a: ISO, b: ISO): number {
  return toNum(b) - toNum(a) + 1;
}
