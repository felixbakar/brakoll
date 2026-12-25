import { finalPayment, findTwins, isDone, matchRows, type BankRow } from './bankfile.ts';
import { occurrences, type Occ, type RecMap } from './bills.ts';
import { addDays, type ISO } from './dates.ts';
import type { Data, Txn } from './types.ts';

/** A purchase from the bank that is in the app in another form too: a ticked bill or a purchase typed in by hand. */
export interface Duplicate { extra: Txn; occ?: Occ; txn?: Txn }

export function findDuplicates(d: Data, recs: RecMap, today: ISO, days = 400): Duplicate[] {
  const from = addDays(today, -days);
  const bank = d.txns.filter((t) => !t.deletedAt && t.kind === 'expense' && !!t.hash && t.date >= from);
  if (!bank.length) return [];
  const byHash = new Map(bank.map((t) => [t.hash!, t]));
  const row = (t: Txn): BankRow => ({ date: t.date, amount: -t.amount, text: t.text, hash: t.hash! });
  const paid = occurrences(d.bills.filter((b) => b.kind === 'bill'), recs, addDays(from, -30), addDays(today, 30), today).filter((o) => isDone(o) && !o.rec?.txHash);
  // Only exact amounts can be the same payment, and comparing those few is quick.
  const amounts = new Set(paid.map(finalPayment)), same = bank.filter((t) => amounts.has(t.amount)), theirs = new Set(same.map((t) => t.amount));
  const pairs = matchRows(same.map(row), paid.filter((o) => theirs.has(finalPayment(o)))), used = new Set(pairs.map((p) => p.row.hash));
  const rest = bank.filter((t) => !used.has(t.hash!)).map(row);
  const hand = d.txns.filter((t) => !t.hash && t.date >= from);
  return [...pairs.map((p) => ({ extra: byHash.get(p.row.hash)!, occ: p.occ })), ...findTwins(rest, rest, hand).map((p) => ({ extra: byHash.get(p.row.hash)!, txn: p.txn }))]
    .sort((a, b) => b.extra.date.localeCompare(a.extra.date));
}
