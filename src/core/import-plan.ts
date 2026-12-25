/**
 * What a bank file means for what is already in the app. Every row is used exactly once: it settles
 * a bill, it is something the user has entered already, or it is a new purchase.
 */
import { findTwins, isDone, matchRows, tidyName, type Balance, type BankFile, type BankRow, type Match, type Recurring } from './bankfile.ts';
import { occId, occurrences, partsSum, type Occ, type RecMap } from './bills.ts';
import { ruleKey } from './categories.ts';
import { addDays, type ISO } from './dates.ts';
import { findUnlisted } from './economy.ts';
import type { Data, Entity, Part, Rec, Settings, Txn } from './types.ts';

/** A bank row and what it already is in the app: a bill, one part of a bill, or a purchase. */
export interface Same { row: BankRow; occ?: Occ; part?: Part; txn?: Txn }
export interface Plan { matches: Match[]; rest: BankRow[]; same: Same[]; known: number; skipped: number; recurring: Recurring[]; balance: Balance | null }

/** Fingerprints of bank rows that are already in the app, however they were used. */
export function knownHashes(data: Data): Set<string> {
  const out = new Set<string>();
  for (const t of data.txns) if (t.hash) out.add(t.hash);
  for (const r of data.recs) { if (r.txHash && r.status === 'paid') out.add(r.txHash); for (const p of r.parts ?? []) if (p.hash) out.add(p.hash); }
  return out;
}

export function planImport({ rows, skipped, balance }: BankFile, data: Data, recs: RecMap, today: ISO): Plan {
  const seen = knownHashes(data), inFile = new Set(rows.map((r) => r.hash));
  const news = rows.filter((r) => !seen.has(r.hash));
  const dates = rows.map((r) => r.date).sort();
  const open: Occ[] = occurrences(data.bills, recs, addDays(dates[0], -30), addDays(dates[dates.length - 1], 30), today).filter((o) => o.status !== 'skipped' && !(o.rec?.txHash && inFile.has(o.rec.txHash)));
  const pairs = matchRows(news, open), used = new Set(pairs.map((m) => m.row.hash));
  // Parts of a bill are purchases as far as the bank knows, so they are looked for the same way.
  const parts = occurrences(data.bills, recs, addDays(dates[0], -120), addDays(dates[dates.length - 1], 120), today).flatMap((occ) => (occ.rec?.parts ?? []).map((part, i) => ({ occ, part, txn: { id: `${occ.id}#${i}`, createdAt: 0, updatedAt: 0, date: part.date, amount: part.amount, kind: 'expense' as const, category: '', text: occ.bill.name, hash: part.hash } })));
  const twins = findTwins(news.filter((r) => !used.has(r.hash)), rows, [...parts.map((p) => p.txn), ...data.txns]).map(({ row, txn }): Same => { const p = parts.find((x) => x.txn === txn); return p ? { row, occ: p.occ, part: p.part } : { row, txn }; });
  for (const t of twins) used.add(t.row.hash);
  return { matches: pairs.filter((m) => !isDone(m.occ)), same: [...pairs.filter((m) => isDone(m.occ)), ...twins], rest: news.filter((r) => !used.has(r.hash)), known: rows.length - news.length, skipped, recurring: findUnlisted(data, today, rows), balance: balance && balance.date <= today && balance.date >= (data.settings.balance?.date ?? '') ? balance : null };
}

/** `same` are rows for things already in the app. Only their fingerprint is saved. */
export interface ImportChoice { pays: { occ: Occ; row: BankRow }[]; txns: { row: BankRow; category: string; learned: boolean }[]; same: Same[]; balance?: Balance | null }
export interface ImportChanges { recs: Rec[]; txns: Txn[]; settings: Settings }

/** The records an import writes. `fresh` gives new ones their id and time. */
export function importChanges(c: ImportChoice, data: Data, recs: RecMap, fresh: <T extends object>(v: T, id?: string) => T & Entity): ImportChanges {
  const touched = new Map<string, Rec>(), txns: Txn[] = [];
  // Several rows can be about the same due date, such as two parts of a rent, so each change builds on the last.
  const edit = (o: Occ, f: (r: Rec) => Partial<Rec>) => { const r = touched.get(o.id) ?? recs.get(o.id) ?? (fresh({ billId: o.bill.id, nominal: o.nominal }, occId(o.bill.id, o.nominal)) as Rec); touched.set(o.id, { ...r, ...f(r), deletedAt: null }); };
  for (const { row, occ, part, txn } of c.same) {
    if (occ && part) { let done = false; edit(occ, (r) => ({ parts: (r.parts ?? []).map((p) => (!done && p.date === part.date && p.amount === part.amount && p.hash === part.hash ? ((done = true), { ...p, hash: row.hash }) : p)) })); }
    else if (occ) edit(occ, () => ({ txHash: row.hash }));
    else if (txn) txns.push({ ...txn, hash: row.hash });
  }
  for (const { occ, row } of c.pays) edit(occ, (r) => ({ status: 'paid', paidOn: row.date, amount: Math.abs(row.amount) + partsSum(r), due: occ.due, auto: false, approx: false, held: false, txHash: row.hash }));
  for (const { row, category } of c.txns) txns.push(fresh({ date: row.date, amount: Math.abs(row.amount), kind: row.amount < 0 ? 'expense' as const : 'income' as const, category, text: tidyName(row.text), hash: row.hash }) as Txn);
  const rules = [...data.settings.rules];
  for (const { row, category, learned } of c.txns) {
    const match = ruleKey(row.text);
    if (!learned || match.length < 3) continue;
    const i = rules.findIndex((r) => r.match === match);
    if (i >= 0) rules[i] = { match, category }; else rules.push({ match, category });
  }
  return { recs: [...touched.values()], txns, settings: { ...data.settings, rules, ...(c.balance ? { balance: c.balance } : {}) } };
}
