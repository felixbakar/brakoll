import { bankDayOnOrAfter, bankDayOnOrBefore } from './bankdays.ts';
import { addDays, addMonths, diffDays, type ISO } from './dates.ts';
import { shareOf, type Ore } from './money.ts';
import { termDates, timesPerYear } from './recurrence.ts';
import type { Bill, Rec, Term } from './types.ts';

export type Status = 'paid' | 'skipped' | 'overdue' | 'soon' | 'upcoming';

/** One due date of one bill, with everything the user has done to it applied. */
export interface Occ {
  id: string;
  bill: Bill;
  nominal: ISO;
  due: ISO;
  /** The day to act: last safe bank day for manual payments, draw day for automatic ones. */
  payBy: ISO;
  amount: Ore;
  mine: Ore;
  /** Still to pay: the amount minus what was paid in parts. Nothing when it is paid or skipped. */
  left: Ore;
  /** The amount is a guess from earlier bills, not something on an invoice. */
  estimated: boolean;
  status: Status;
  rec: Rec | null;
}

export const partsSum = (rec: Pick<Rec, 'parts'> | null | undefined): Ore => (rec?.parts ?? []).reduce((a, p) => a + p.amount, 0);

export type RecMap = Map<string, Rec>;

export const occId = (billId: string, nominal: ISO) => `${billId}|${nominal}`;

/** The money moves without the user doing anything. An e-invoice still has to be approved. */
export const isAutomatic = (b: Pick<Bill, 'kind' | 'method'> & { payer?: Bill['payer'] }) => b.payer !== 'other' && (b.kind === 'income' || b.method === 'autogiro' || b.method === 'card');

/** What leaves my account for a bill of this size: all of it, or only my part when someone else pays the invoice. */
export const cashPart = (b: Bill, whole: Ore): Ore => (b.payer === 'other' ? shareOf(whole, b.share) : whole);

/** Bills are drawn on the next bank day, salaries arrive on the one before. */
export function payByDate(bill: Bill, due: ISO): ISO {
  if (bill.kind === 'income') return bankDayOnOrBefore(due);
  if (bill.payer === 'other' || bill.method === 'card' || bill.method === 'swish') return due;
  return bill.method === 'autogiro' ? bankDayOnOrAfter(due) : bankDayOnOrBefore(due);
}

export function currentTerm(bill: Bill, at?: ISO): Term {
  const terms = bill.terms;
  let pick = terms[0];
  for (const t of terms) if (!at || t.start <= at) pick = t;
  return pick;
}

/** Nominal dates in [from, to] with the term that produced each. */
export function nominals(bill: Bill, from: ISO, to: ISO): { nominal: ISO; term: Term }[] {
  const last = bill.end && bill.end < to ? bill.end : to;
  const out: { nominal: ISO; term: Term }[] = [];
  const seen = new Set<ISO>();
  bill.terms.forEach((term, i) => {
    const next = bill.terms[i + 1];
    const cap = next && addDays(next.start, -1) < last ? addDays(next.start, -1) : last;
    for (const nominal of termDates(term, from, cap)) {
      if (!seen.has(nominal)) { seen.add(nominal); out.push({ nominal, term }); }
    }
  });
  return out;
}

/**
 * A likely amount for a bill that varies: last year's bill for the same month, scaled by how
 * this year has compared so far. Without a year of history it is the mean of the last three.
 */
export function estimate(bill: Bill, recs: RecMap, nominal: ISO): Ore | null {
  if (!bill.variable) return null;
  const paid = recsOf(recs, bill.id).filter((r) => r.status === 'paid' && r.amount && !r.approx && r.nominal < nominal).sort((a, b) => b.nominal.localeCompare(a.nominal));
  if (paid.length < 2) return null;
  // A price typed in after the last payment is the user's own guess and wins.
  const term = currentTerm(bill, nominal);
  if (bill.terms.length > 1 && term.start > paid[0].nominal) return null;
  const mean = (l: Rec[]) => l.reduce((s, r) => s + r.amount!, 0) / l.length;
  const byMonth = new Map(paid.map((r) => [r.nominal.slice(0, 7), r]));
  const yearBefore = (iso: ISO) => byMonth.get(addMonths(iso.slice(0, 8) + '01', -12).slice(0, 7));
  const recent = paid.slice(0, 3), same = yearBefore(nominal), pairs = recent.filter((r) => yearBefore(r.nominal));
  let v = mean(recent);
  if (same && pairs.length >= 2) v = same.amount! * Math.min(2, Math.max(0.5, mean(pairs) / mean(pairs.map((r) => yearBefore(r.nominal)!))));
  const step = v >= 10_000 ? 1000 : 100;
  return Math.round(v / step) * step;
}

function build(bill: Bill, nominal: ISO, termAmount: Ore, rec: Rec | null, today: ISO, soonDays: number, recs: RecMap): Occ {
  const due = rec?.due || nominal;
  const payBy = payByDate(bill, due);
  const guess = rec?.amount == null && rec?.status !== 'paid' ? estimate(bill, recs, nominal) : null;
  const amount = rec?.amount ?? guess ?? cashPart(bill, termAmount);
  let status: Status;
  if (rec?.status === 'paid') status = 'paid';
  else if (rec?.status === 'skipped') status = 'skipped';
  else if (today > (isAutomatic(bill) ? (payBy > due ? payBy : due) : due)) status = 'overdue';
  else if (diffDays(today, payBy) <= soonDays) status = 'soon';
  else status = 'upcoming';
  const left = status === 'paid' || status === 'skipped' ? 0 : Math.max(0, amount - partsSum(rec));
  return { id: occId(bill.id, nominal), bill, nominal, due, payBy, amount, left, mine: bill.payer === 'other' ? amount : shareOf(amount, bill.share), estimated: guess !== null || !!rec?.approx, status, rec };
}

const grouped = new WeakMap<RecMap, Map<string, Rec[]>>();

/** Records per bill. The map is replaced on every change, so it can be indexed once. */
export function recsOf(recs: RecMap, billId: string): Rec[] {
  let by = grouped.get(recs);
  if (!by) {
    by = new Map();
    for (const r of recs.values()) {
      if (r.deletedAt) continue;
      const list = by.get(r.billId);
      if (list) list.push(r); else by.set(r.billId, [r]);
    }
    grouped.set(recs, by);
  }
  return by.get(billId) ?? [];
}

/** Moved due dates can enter or leave the window, so look as far outside it as they moved. */
const slackOf = (list: Rec[]) => list.reduce((m, r) => (r.due && r.due !== r.nominal ? Math.max(m, Math.abs(diffDays(r.nominal, r.due))) : m), 0);

export function occurrences(bills: Bill[], recs: RecMap, from: ISO, to: ISO, today: ISO, soonDays = 5): Occ[] {
  const out: Occ[] = [];
  for (const bill of bills) {
    if (bill.deletedAt) continue;
    const mine = new Map(recsOf(recs, bill.id).map((r) => [r.nominal, r]));
    const used = new Set<ISO>();
    const slack = slackOf(recsOf(recs, bill.id));
    for (const { nominal, term } of nominals(bill, addDays(from, -slack), addDays(to, slack))) {
      used.add(nominal);
      const rec = mine.get(nominal) ?? null;
      if (bill.paused && !rec?.status) continue;
      out.push(build(bill, nominal, term.amount, rec, today, soonDays, recs));
    }
    // Paid history survives even when the schedule that produced it is gone.
    for (const rec of mine.values()) {
      const due = rec.due || rec.nominal;
      if (!used.has(rec.nominal) && rec.status && due >= from && due <= to) {
        out.push(build(bill, rec.nominal, currentTerm(bill, rec.nominal).amount, rec, today, soonDays, recs));
      }
    }
  }
  return out
    .filter((o) => o.due >= from && o.due <= to)
    .sort((a, b) => (a.due < b.due ? -1 : a.due > b.due ? 1 : b.amount - a.amount || a.bill.name.localeCompare(b.bill.name, 'sv')));
}

/** The answer goes years back and one screen asks for it several times, so the last one is kept. */
const lateOf = new WeakMap<RecMap, { bills: Bill[]; today: ISO; list: Occ[] }>();

/** Everything still unpaid from before today, however old. */
export function overdue(bills: Bill[], recs: RecMap, today: ISO): Occ[] {
  const old = lateOf.get(recs);
  if (old && old.bills === bills && old.today === today) return [...old.list];
  const list = findOverdue(bills, recs, today);
  lateOf.set(recs, { bills, today, list });
  return [...list];
}

function findOverdue(bills: Bill[], recs: RecMap, today: ISO): Occ[] {
  const live = bills.filter((b) => b.kind === 'bill' && !b.deletedAt);
  if (!live.length) return [];
  let first = today;
  for (const b of live) if (b.terms[0] && b.terms[0].start < first) first = b.terms[0].start;
  return occurrences(live, recs, first, today, today).filter((o) => o.status === 'overdue');
}

/** Due dates that should be marked as paid by themselves by now. */
export function toAutoSettle(bills: Bill[], recs: RecMap, today: ISO): Occ[] {
  const live = bills.filter((b) => b.autoMark && b.payer !== 'other' && !b.deletedAt && !b.paused);
  if (!live.length) return [];
  let first = today;
  for (const b of live) if (b.terms[0].start < first) first = b.terms[0].start;
  return occurrences(live, recs, first, addDays(today, 10), today)
    .filter((o) => o.status !== 'paid' && o.status !== 'skipped' && !o.rec?.held && o.payBy <= today);
}

export function lastHandled(bill: Bill, recs: RecMap): ISO | null {
  let last: ISO | null = null;
  for (const r of recsOf(recs, bill.id)) if (r.status && (!last || r.nominal > last)) last = r.nominal;
  return last;
}

/** The first due date that is neither paid nor skipped. */
export function nextOpen(bill: Bill, recs: RecMap, today: ISO): Occ | null {
  const first = bill.terms[0].start;
  const from = first < today ? first : today;
  const far = addDays(first > today ? first : today, 800);
  return occurrences([{ ...bill, paused: false }], recs, from, far, today).find((o) => o.status !== 'paid' && o.status !== 'skipped') ?? null;
}

/**
 * Applies a new price or rhythm to everything not yet handled. Terms that already
 * have paid dates are closed, not rewritten.
 */
export function applyTerm(bill: Bill, next: Term, handledUpTo: ISO | null): Term[] {
  const kept = handledUpTo ? bill.terms.filter((t) => t.start <= handledUpTo) : [];
  if (!kept.length) return [{ ...next, until: null }];
  const lastKept = kept[kept.length - 1];
  const closed = [...kept.slice(0, -1), { ...lastKept, until: lastKept.until && lastKept.until < handledUpTo! ? lastKept.until : handledUpTo }];
  return next.start > handledUpTo! ? [...closed, { ...next, until: null }] : [...kept.slice(0, -1), { ...next, until: null }];
}

/** The price and rhythm that a change in the form is about, and the one already known to take over after it. */
export function editTerm(bill: Bill, recs: RecMap, today: ISO): { term: Term; later: Term | null; next: ISO } {
  const last = bill.terms[bill.terms.length - 1], next = last.unit === 'once' ? last.start : nextOpen(bill, recs, today)?.nominal ?? last.start;
  const term = last.unit === 'once' ? last : currentTerm(bill, next);
  return { term, later: bill.terms[bill.terms.indexOf(term) + 1] ?? null, next };
}

/** Lets another price take over from the first due date on or after a day, in the same rhythm. */
export function withLater(terms: Term[], later: { from: ISO; amount: Ore } | null): Term[] {
  const base = { ...terms[terms.length - 1], until: null }, rest = terms.slice(0, -1);
  if (!later || base.unit === 'once') return [...rest, base];
  if (later.from <= base.start) return [...rest, { ...base, amount: later.amount }];
  const start = termDates(base, later.from, base.unit === 'week' ? addDays(later.from, 7 * base.every + 7) : addMonths(later.from, base.every + 1))[0];
  const day = base.unit === 'month' && !base.eom ? base.day ?? (start.slice(8) === base.start.slice(8) ? null : Number(base.start.slice(8))) : null;
  return [...rest, { ...base, until: addDays(start, -1) }, { ...base, start, day, amount: later.amount }];
}

/** Everything a saved form means for the price list. What is paid, and what was not touched, stays as it is. */
export function editTerms(bill: Bill, recs: RecMap, today: ISO, next: Term, later: { from: ISO; amount: Ore } | null): Term[] {
  const old = editTerm(bill, recs, today), same = sameTerm(old.term, next);
  if (same && (later ? !!old.later && old.later.start === later.from && old.later.amount === later.amount : !old.later)) return bill.terms;
  const cut = bill.terms.slice(0, bill.terms.indexOf(old.term) + 1);
  return withLater(same ? cut : applyTerm({ ...bill, terms: cut }, next, lastHandled(bill, recs)), later);
}

export function sameTerm(a: Term, b: Term): boolean {
  return a.start === b.start && a.unit === b.unit && a.every === b.every && !!a.eom === !!b.eom && (a.day ?? null) === (b.day ?? null) && a.amount === b.amount;
}

/** What the bill costs per year at today's price. */
export function yearlyCost(bill: Bill, at: ISO): Ore {
  if (bill.paused || (bill.end && bill.end < at)) return 0;
  const t = currentTerm(bill, at);
  return Math.round(cashPart(bill, t.amount) * timesPerYear(t.unit, t.every));
}
