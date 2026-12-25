import { applyTerm, lastHandled, occId, partsSum, sameTerm, toAutoSettle, type Occ } from '../core/bills.ts';
import { addDays, type ISO } from '../core/dates.ts';
import type { Buy } from '../core/parse-buy.ts';
import type { ParsedBill } from '../core/parse-bill.ts';
import { termDates } from '../core/recurrence.ts';
import { formatKr, type Ore } from '../core/money.ts';
import { ruleKey } from '../core/categories.ts';
import type { Debt } from '../core/economy.ts';
import type { Duplicate } from '../core/duplicates.ts';
import { billFromRecurring, historyOf, tidyName, type Balance, type BankRow, type Recurring } from '../core/bankfile.ts';
import { readBill } from '../core/validate.ts';
import type { Bill, Entity, Part, Rec, Term, Txn } from '../core/types.ts';
import { commit, fresh, getState, newId, stamp, toast, type Change } from './store.ts';
import * as db from './db.ts';

const recFor = (o: Occ): Rec => getState().recs.get(o.id) ?? { ...fresh({ billId: o.bill.id, nominal: o.nominal }, occId(o.bill.id, o.nominal)) };
const recChange = (o: Occ, patch: Partial<Rec>): Change => ({ table: 'recs', value: { ...recFor(o), ...patch, deletedAt: null } });

export function pay(o: Occ, opts: { on?: ISO; amount?: Ore; txHash?: string } = {}) {
  // The amount is frozen here, so later price changes never alter what was paid.
  const change = recChange(o, { status: 'paid', paidOn: opts.on ?? getState().today, amount: opts.amount ?? o.amount, due: o.due, auto: false, approx: false, held: false, ...(opts.txHash ? { txHash: opts.txHash } : {}) });
  return commit([change], o.bill.kind === 'income' ? `${o.bill.name} mottagen` : `${o.bill.name} betald`);
}
export function unpay(o: Occ) {
  return commit([recChange(o, { status: null, paidOn: null, auto: false, approx: false, held: true, ...(getState().recs.get(o.id)?.approx ? { amount: null } : {}), settledOn: null, txHash: null })], `${o.bill.name} är obetald igen`);
}
export function skip(o: Occ) {
  return commit([recChange(o, { status: 'skipped', paidOn: null, amount: o.amount, due: o.due })], `${o.bill.name} överhoppad`);
}
export function editOcc(o: Occ, patch: { amount?: Ore; due?: ISO; note?: string; paidOn?: ISO; files?: string[] }, label?: string) {
  return commit([recChange(o, patch.amount === undefined ? patch : { ...patch, approx: false })], label);
}
/** One part of a bill. The last part settles it, and then it is ticked off like any other. */
export function payPart(o: Occ, amount: Ore, on: ISO) {
  const parts = [...(getState().recs.get(o.id)?.parts ?? []), { date: on, amount }].sort((a, b) => a.date.localeCompare(b.date));
  if (amount >= o.left) return pay(o, { on });
  return commit([recChange(o, { parts })], `${formatKr(o.left - amount)} kvar på ${o.bill.name}`);
}
export function removePart(o: Occ, i: number) {
  return commit([recChange(o, { parts: (getState().recs.get(o.id)?.parts ?? []).filter((_, k) => k !== i) })], 'Delbetalningen är borttagen');
}
export function payMany(list: Occ[]) {
  return commit(list.map((o) => recChange(o, { status: 'paid', paidOn: getState().today, amount: o.amount, due: o.due, auto: false })), `${list.length} räkningar betalda`);
}
/** Squares things with one person: what they owed is paid back, my parts are sent. */
export function settleDebts(list: Debt[]) {
  const today = getState().today;
  return commit(list.map((x): Change => {
    if (x.txn) return { table: 'txns', value: { ...x.txn, settledOn: today } };
    const o = x.occ!;
    return recChange(o, x.amount > 0 ? { settledOn: today } : { status: 'paid', paidOn: today, amount: o.amount, due: o.due, auto: false, approx: false, held: false });
  }), list.length === 1 ? `${list[0].name} är uppgjort` : 'Allt är uppgjort');
}

/** Direct debits and salaries mark themselves on the bank day the money moves. */
export function autoSettle() {
  const { data, recs, today } = getState();
  const list = toAutoSettle(data.bills, recs, today);
  if (!list.length) return;
  void commit(list.map((o) => recChange(o, { status: 'paid', paidOn: o.payBy, amount: o.amount, due: o.due, auto: true, approx: o.bill.variable && o.rec?.amount == null })));
  const bills = list.filter((o) => o.bill.kind === 'bill');
  if (bills.length) toast(bills.length === 1 ? `${bills[0].bill.name} drogs och är markerad som betald` : `${bills.length} autogiron drogs och är markerade som betalda`);
}

export async function saveBill(draft: Omit<Bill, keyof Entity | 'terms'>, term: Term, existing: Bill | null, file?: File) {
  if (!existing) {
    const bill = fresh({ ...draft, terms: [term] }) as Bill, changes: Change[] = [{ table: 'bills', value: bill }];
    const id = file ? await storePhoto(file) : null, nominal = termDates(term, term.start, addDays(term.start, 40))[0];
    if (id && nominal) changes.push({ table: 'recs', value: fresh({ billId: bill.id, nominal, files: [id] }, occId(bill.id, nominal)) as Rec });
    return commit(changes, `${draft.name} tillagd`);
  }
  const handled = lastHandled(existing, getState().recs);
  const last = existing.terms[existing.terms.length - 1];
  const terms = sameTerm(last, term) ? existing.terms : applyTerm(existing, term, handled);
  return commit([{ table: 'bills', value: { ...existing, ...draft, terms } }], `${draft.name} sparad`);
}
/** Puts what an invoice says on a due date that is already there: amount, day, OCR and the file itself. */
export async function fillFromInvoice(o: Occ, p: ParsedBill, file?: File) {
  const id = file ? await storePhoto(file) : null, old = getState().recs.get(o.id);
  const bill = { ...o.bill, ocr: p.ocr || o.bill.ocr, giro: o.bill.giro || p.giro };
  const changes: Change[] = [recChange(o, { ...(p.amount !== null ? { amount: p.amount, approx: false } : {}), ...(p.due ? { due: p.due } : {}), ...(id ? { files: [...(old?.files ?? []), id] } : {}) })];
  if (bill.ocr !== o.bill.ocr || bill.giro !== o.bill.giro) changes.push({ table: 'bills', value: bill });
  return commit(changes, `${o.bill.name} är ifylld`);
}
export function patchBill(b: Bill, patch: Partial<Bill>, label: string) {
  return commit([{ table: 'bills', value: { ...b, ...patch } }], label);
}

type Deletable = Exclude<Change['table'], 'settings' | 'recs' | 'budgets'>;
export function remove(table: Deletable, value: Entity, name: string) {
  return commit([{ table, value: { ...value, deletedAt: stamp() } } as Change], `${name} borttagen`);
}
export function restore(table: Deletable, value: Entity, name: string) {
  return commit([{ table, value: { ...value, deletedAt: null } } as Change], `${name} återställd`, { undoable: false });
}

/** Other purchases from the same place, found the same way as learned categories. */
export function sameShop(t: Pick<Txn, 'text' | 'kind'>, id: string | null): Txn[] {
  const key = ruleKey(t.text);
  return key.length < 3 ? [] : getState().data.txns.filter((x) => !x.deletedAt && x.id !== id && x.kind === t.kind && ruleKey(x.text) === key);
}

/** Moves every purchase from one shop to a category and remembers it for the next bank file. */
export function saveTxnForAll(v: Omit<Txn, keyof Entity>, existing: Txn) {
  const others = sameShop(v, existing.id).filter((x) => x.category !== v.category), { settings } = getState().data, match = ruleKey(v.text);
  return commit([
    { table: 'txns', value: { ...existing, ...v } }, ...others.map((x) => ({ table: 'txns' as const, value: { ...x, category: v.category } })),
    { table: 'settings', value: { ...settings, rules: [...settings.rules.filter((r) => r.match !== match), { match, category: v.category }] } },
  ], `${others.length + 1} köp har fått ny kategori`);
}

export function saveTxn(v: Omit<Txn, keyof Entity>, existing: Txn | null) {
  return commit([{ table: 'txns', value: existing ? { ...existing, ...v } : (fresh(v) as Txn) }], existing ? 'Ändringen är sparad' : v.kind === 'income' ? 'Inkomst tillagd' : 'Utgift tillagd');
}
/** Several purchases at once, from one line of text. */
export function saveBuys(list: Buy[]) {
  const changes = list.map((b): Change => ({ table: 'txns', value: fresh({ date: b.date, amount: b.amount, kind: 'expense' as const, category: b.category, text: b.text, hash: null }) as Txn }));
  return commit(changes, list.length === 1 ? `${list[0].text || 'Köpet'} är tillagt` : `${list.length} köp är tillagda`);
}
export function setBudgets(list: { id: string; amount: Ore }[]) {
  const { data } = getState();
  return commit(list.map(({ id, amount }): Change => { const old = data.budgets.find((b) => b.id === id); return { table: 'budgets', value: old ? { ...old, amount, deletedAt: null } : { ...fresh({ amount }, id) } }; }), 'Budgeten är klar');
}
export function setBudget(category: string, amount: Ore) {
  const old = getState().data.budgets.find((b) => b.id === category);
  return commit([{ table: 'budgets', value: old ? { ...old, amount, deletedAt: null } : { ...fresh({ amount }, category) } }]);
}

/** `same` are rows for things already in the app. Only their fingerprint is saved. */
export interface ImportChoice { pays: { occ: Occ; row: BankRow }[]; txns: { row: BankRow; category: string; learned: boolean }[]; same: Same[]; balance?: Balance | null }
/** A bank row and what it already is in the app: a bill, one part of a bill, or a purchase. */
export interface Same { row: BankRow; occ?: Occ; part?: Part; txn?: Txn }

export function importBank(c: ImportChoice) {
  const { data } = getState();
  const changes: Change[] = c.pays.map(({ occ, row }) => recChange(occ, { status: 'paid', paidOn: row.date, amount: Math.abs(row.amount) + partsSum(occ.rec), due: occ.due, auto: false, approx: false, txHash: row.hash }));
  for (const { row, occ, part } of c.same) if (occ && part) {
    const old = changes.find((x) => x.table === 'recs' && x.value.id === occ.id)?.value as Rec | undefined, rec = old ?? recFor(occ);
    const next = { ...rec, parts: (rec.parts ?? []).map((p) => (p.date === part.date && p.amount === part.amount && !p.hash ? { ...p, hash: row.hash } : p)) };
    if (old) Object.assign(old, next); else changes.push({ table: 'recs', value: next });
  }
  for (const { row, occ, part, txn } of c.same) if (!part) changes.push(occ ? recChange(occ, { txHash: row.hash }) : { table: 'txns', value: { ...txn!, hash: row.hash } });
  for (const { row, category } of c.txns) {
    changes.push({ table: 'txns', value: fresh({ date: row.date, amount: Math.abs(row.amount), kind: row.amount < 0 ? 'expense' as const : 'income' as const, category, text: tidyName(row.text), hash: row.hash }) as Txn });
  }
  const rules = [...data.settings.rules];
  for (const { row, category, learned } of c.txns) {
    const match = ruleKey(row.text);
    if (!learned || match.length < 3) continue;
    const i = rules.findIndex((r) => r.match === match);
    if (i >= 0) rules[i] = { match, category }; else rules.push({ match, category });
  }
  changes.push({ table: 'settings', value: { ...data.settings, rules, ...(c.balance ? { balance: c.balance } : {}) } });
  const done = [c.pays.length && `${c.pays.length} ${c.pays.length === 1 ? 'räkning betald' : 'räkningar betalda'}`, c.txns.length && `${c.txns.length} köp inlästa`].filter(Boolean);
  return commit(changes, done.length ? done.join(', ') : undefined);
}

/** Takes away the copy from the bank. What stays gets its fingerprint, so the next bank file knows it. */
export function removeDuplicates(list: Duplicate[]) {
  const changes = list.flatMap(({ extra, occ, txn }): Change[] => [
    { table: 'txns', value: { ...extra, deletedAt: stamp() } },
    occ ? recChange(occ, { txHash: extra.hash }) : { table: 'txns', value: { ...txn!, hash: extra.hash } },
  ]);
  return commit(changes, `${list.length} ${list.length === 1 ? 'dubblett' : 'dubbletter'} borttagna`.replace(/^1 dubblett borttagna/, '1 dubblett borttagen'));
}

/** Bills for payments that come back every month in the bank rows, with those payments as their history. */
export function addRecurring(list: Recurring[]) {
  const { data, today } = getState(), changes: Change[] = [], names: string[] = [];
  for (const r of list) {
    const bill = readBill(fresh(billFromRecurring(r, data.settings.rules, today)));
    if (!bill) continue;
    names.push(bill.name);
    changes.push({ table: 'bills', value: bill });
    const { paid, unknown } = historyOf(r, today);
    const add = (nominal: ISO, more: Partial<Rec>) => changes.push({ table: 'recs', value: fresh({ billId: bill.id, nominal, ...more }, occId(bill.id, nominal)) as Rec });
    for (const { nominal, row } of paid) {
      add(nominal, { status: 'paid', paidOn: row.date, amount: row.amount, txHash: row.hash });
      const txn = row.txn && data.txns.find((t) => t.id === row.txn);
      if (txn) changes.push({ table: 'txns', value: { ...txn, deletedAt: stamp() } }); // it lives on as a paid bill
    }
    for (const nominal of unknown) add(nominal, { status: 'skipped' });
  }
  return commit(changes, names.length === 1 ? `${names[0]} är tillagd` : `${names.length} är tillagda`);
}

/** Hashes of bank rows that are already in the app, however they were used. */
export function knownHashes(): Set<string> {
  const { data } = getState();
  const out = new Set<string>();
  for (const t of data.txns) if (t.hash) out.add(t.hash);
  for (const r of data.recs) { if (r.txHash && r.status === 'paid') out.add(r.txHash); for (const p of r.parts ?? []) if (p.hash) out.add(p.hash); }
  return out;
}

/** Photos are scaled down before saving: a receipt must be readable, not huge. */
export async function storePhoto(file: File): Promise<string | null> {
  try {
    const pdf = file.type === 'application/pdf', bytes = pdf ? await file.arrayBuffer() : await shrink(file), id = newId();
    await db.write([{ store: 'files', value: { id, name: file.name, type: pdf ? file.type : 'image/jpeg', bytes, createdAt: Date.now() } as db.StoredFile }]);
    return id;
  } catch (e) {
    console.error('photo failed', e);
    toast('Bilden kunde inte läsas. Prova en skärmdump av den i stället.', { tone: 'bad' });
    return null;
  }
}
export async function addPhoto(o: Occ, file: File): Promise<void> {
  const id = await storePhoto(file);
  if (id) await editOcc(o, { files: [...(getState().recs.get(o.id)?.files ?? []), id] }, 'Bilden är sparad');
}

async function shrink(file: File): Promise<ArrayBuffer> {
  const url = URL.createObjectURL(file);
  try {
    const img = new Image();
    img.src = url;
    await img.decode();
    const k = Math.min(1, 1600 / Math.max(img.naturalWidth, img.naturalHeight));
    const c = document.createElement('canvas');
    c.width = Math.round(img.naturalWidth * k); c.height = Math.round(img.naturalHeight * k);
    const g = c.getContext('2d')!;
    g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height);
    g.drawImage(img, 0, 0, c.width, c.height);
    const blob = await new Promise<Blob | null>((r) => c.toBlob(r, 'image/jpeg', 0.82));
    if (!blob) throw new Error('canvas gave no image');
    return await blob.arrayBuffer();
  } finally { URL.revokeObjectURL(url); }
}
