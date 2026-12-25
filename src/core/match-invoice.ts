import { nameLikeness } from './bankfile.ts';
import { occurrences, type Occ, type RecMap } from './bills.ts';
import { addDays, diffDays, type ISO } from './dates.ts';
import type { ParsedBill } from './parse-bill.ts';
import type { Data } from './types.ts';

const digits = (s: string) => s.replace(/\D/g, '');
/** Things a home has one of. An electricity invoice most likely belongs to the only electricity bill. */
const ONE_OF = new Set(['el', 'boende', 'internet']);

/**
 * The unpaid bill an invoice probably belongs to. The same account number says most, then the
 * name, then being the only bill of its kind. The user always gets the question.
 */
export function matchInvoice(p: ParsedBill, d: Data, recs: RecMap, today: ISO): Occ | null {
  const bills = d.bills.filter((b) => !b.deletedAt && !b.paused && b.kind === 'bill' && b.payer !== 'other'), due = p.due ?? today;
  const open = (list: typeof bills, days: number) => occurrences(list, recs, addDays(due, -days), addDays(due, days), today).filter((o) => o.status !== 'paid' && o.status !== 'skipped');
  // Different account numbers mean different companies, whatever the names say.
  const other = (giro: string) => !!giro && !!p.giro && digits(giro) !== digits(p.giro);
  const far = (o: Occ) => Math.abs(diffDays(o.due, due)) + (p.amount !== null && o.amount ? Math.min(20, (Math.abs(p.amount - o.amount) / o.amount) * 40) : 0);
  const best = (list: Occ[]) => list.sort((a, b) => far(a) - far(b))[0] ?? null;
  const giro = p.giro ? open(bills.filter((b) => b.giro && digits(b.giro) === digits(p.giro)), 20) : [];
  if (giro.length) return best(giro);
  const named = p.name ? open(bills.filter((b) => !other(b.giro) && Math.max(nameLikeness(b.name, p.name), nameLikeness(p.name, b.name)) > 0.49), 20) : [];
  if (named.length) return best(named);
  if (!p.category || !ONE_OF.has(p.category)) return null;
  const kin = bills.filter((b) => b.category === p.category), only = open(kin.filter((b) => !other(b.giro)), 12);
  return kin.length === 1 && only.length === 1 ? only[0] : null;
}
