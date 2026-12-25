import { guessCategory, guessIncome, INCOME_IDS } from './categories.ts';
import { addMonths, diffDays, isISO, make, parts, type ISO } from './dates.ts';
import { parseAmount, type Ore } from './money.ts';
import { partsSum, type Occ } from './bills.ts';
import type { Txn } from './types.ts';

export interface BankRow { date: ISO; amount: Ore; text: string; hash: string }
/** `balance` is what the account held after the newest row, when the file says so. */
export interface BankFile { rows: BankRow[]; skipped: number; balance?: Balance | null }
export interface Balance { amount: Ore; date: ISO }

/** Files run in either direction, so the newest row is first or last among those with the newest date. */
export function newestBalance(list: { date: ISO; balance: Ore | null }[]): Balance | null {
  const l = list.filter((x) => x.balance !== null);
  if (!l.length) return null;
  const down = l[0].date > l[l.length - 1].date, top = l.reduce((a, x) => (x.date > a ? x.date : a), ''), same = l.filter((x) => x.date === top);
  const pick = down ? same[0] : same[same.length - 1];
  return { amount: pick.balance!, date: pick.date };
}

/** Files from Swedish banks are UTF-8 or Windows-1252, never labelled. */
export function decodeText(bytes: Uint8Array): string {
  if (bytes[0] === 0xff && bytes[1] === 0xfe) return new TextDecoder('utf-16le').decode(bytes);
  try { return new TextDecoder('utf-8', { fatal: true }).decode(bytes).replace(/^\ufeff/, ''); }
  catch { return new TextDecoder('windows-1252').decode(bytes); }
}

export function parseCsv(text: string): string[][] {
  const head = text.split(/\r?\n/).slice(0, 12).join('\n');
  const count = (c: string) => head.split(c).length - 1;
  const delim = [';', '\t', ','].sort((a, b) => count(b) - count(a))[0];
  const rows: string[][] = [];
  let row: string[] = [], cell = '', quoted = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (quoted) {
      if (c === '"') { if (text[i + 1] === '"') { cell += '"'; i++; } else quoted = false; }
      else cell += c;
    } else if (c === '"' && cell.trim() === '') { quoted = true; cell = ''; }
    else if (c === delim) { row.push(cell.trim()); cell = ''; }
    else if (c === '\n') { row.push(cell.trim()); rows.push(row); row = []; cell = ''; }
    else if (c !== '\r') cell += c;
  }
  if (cell || row.length) { row.push(cell.trim()); rows.push(row); }
  return rows.filter((r) => r.some(Boolean));
}

const HEAD = {
  date: /^(bokförings?dag|bokförings?datum|transaktionsdatum|transaktionsdag|reskontradatum|datum|date|valutadatum|valutadag)$/i,
  amount: /^(belopp|amount|transaktionsbelopp|insättning\/uttag|summa|belopp sek)$/i,
  text: /^(beskrivning|text|rubrik|transaktionstext|transaktion|meddelande|mottagare|namn|avsändare|referens|description|specifikation|typ av transaktion|transaktionstyp|butik)$/i,
  out: /^(uttag|debet|utgift)$/i,
  in: /^(insättning|kredit|inkomst)$/i,
};
const TEXT_ORDER = [/^(beskrivning|description|specifikation)$/i, /^(text|transaktionstext|rubrik|namn|butik|mottagare)$/i, /^(meddelande|referens|transaktion|avsändare)$/i, /./];

function readDate(s: string): ISO | null {
  const t = s.trim().slice(0, 10);
  let m = /^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})$/.exec(t);
  let iso = m ? make(+m[1], +m[2], +m[3]) : null;
  if (!iso && (m = /^(\d{4})(\d{2})(\d{2})$/.exec(t))) iso = make(+m[1], +m[2], +m[3]);
  if (!iso && (m = /^(\d{1,2})[-/.](\d{1,2})[-/.](\d{4})$/.exec(t))) iso = make(+m[3], +m[2], +m[1]);
  if (!iso && (m = /^(\d{2})-(\d{2})-(\d{2})$/.exec(t))) iso = make(2000 + +m[1], +m[2], +m[3]);
  return iso && isISO(iso) ? iso : null;
}

/** Finds date, amount and text columns in any bank's table, with or without a header row. */
export function readTable(table: string[][]): BankFile {
  let head = -1;
  for (let i = 0; i < Math.min(table.length, 25); i++) {
    const cells = table[i];
    if (cells.some((c) => HEAD.date.test(c)) && cells.some((c) => HEAD.amount.test(c) || HEAD.out.test(c))) { head = i; break; }
  }
  let dateCol = -1, amountCol = -1, outCol = -1, inCol = -1;
  let textCols: number[] = [];
  if (head >= 0) {
    const h = table[head];
    dateCol = h.findIndex((c) => /^(transaktionsdatum|transaktionsdag)$/i.test(c));
    if (dateCol < 0) dateCol = h.findIndex((c) => HEAD.date.test(c));
    amountCol = h.findIndex((c) => HEAD.amount.test(c));
    outCol = h.findIndex((c) => HEAD.out.test(c));
    inCol = h.findIndex((c) => HEAD.in.test(c));
    textCols = h.map((c, i) => (HEAD.text.test(c) ? i : -1)).filter((i) => i >= 0)
      .sort((a, b) => TEXT_ORDER.findIndex((re) => re.test(h[a])) - TEXT_ORDER.findIndex((re) => re.test(h[b])));
  } else {
    // No header: learn the columns from what the cells look like.
    const sample = table.slice(0, 30);
    const width = Math.max(0, ...sample.map((r) => r.length));
    const score = (col: number, ok: (s: string) => boolean) => sample.filter((r) => r[col] && ok(r[col])).length / Math.max(1, sample.length);
    for (let c = 0; c < width; c++) {
      if (dateCol < 0 && score(c, (s) => !!readDate(s)) > 0.7) dateCol = c;
      else if (amountCol < 0 && score(c, (s) => parseAmount(s) !== null && !readDate(s)) > 0.7) amountCol = c;
      else if (score(c, (s) => /[a-zåäö]{2,}/i.test(s)) > 0.6) textCols.push(c);
    }
  }
  if (dateCol < 0 || (amountCol < 0 && outCol < 0)) return { rows: [], skipped: table.length };
  const raw: Omit<BankRow, 'hash'>[] = [], held: { date: ISO; balance: Ore | null }[] = [];
  const saldo = head >= 0 ? table[head].findIndex((c) => /^(bokfört |disponibelt )?(saldo|balance)$/i.test(c)) : -1;
  let skipped = 0;
  for (const r of table.slice(head + 1)) {
    const date = readDate(r[dateCol] ?? '');
    let amount = amountCol >= 0 ? parseAmount(r[amountCol] ?? '') : null;
    if (amount === null && outCol >= 0) {
      const o = parseAmount(r[outCol] ?? ''), i = inCol >= 0 ? parseAmount(r[inCol] ?? '') : null;
      amount = o ? -Math.abs(o) : i ? Math.abs(i) : null;
    }
    if (!date || !amount) { skipped++; continue; }
    held.push({ date, balance: saldo >= 0 ? parseAmount(r[saldo] ?? '') : null });
    raw.push({ date, amount, text: textCols.map((c) => r[c] ?? '').find((s) => /[a-zåäö0-9]/i.test(s)) ?? '' });
  }
  return { rows: makeRows(raw), skipped, balance: newestBalance(held) };
}

/** Gives every row a fingerprint. Two identical purchases the same day are two rows, not a duplicate. */
export function makeRows(raw: Omit<BankRow, 'hash'>[]): BankRow[] {
  const seen = new Map<string, number>();
  return raw.map((r) => {
    const text = r.text.replace(/\s+/g, ' ').trim() || 'Utan text', key = `${r.date}|${r.amount}|${text.toLowerCase()}`, n = (seen.get(key) ?? 0) + 1;
    seen.set(key, n);
    return { ...r, text, hash: `${key}|${n}` };
  });
}

function words(s: string): string[] {
  return s.toLowerCase().replace(/[^a-zåäöéü0-9]+/g, ' ').split(' ').filter((w) => w.length > 2 && !/^\d+$/.test(w) && !['och', 'aktiebolag', 'sverige', 'betalning', 'autogiro', 'faktura'].includes(w));
}

export function nameLikeness(a: string, b: string): number {
  const x = words(a), y = words(b);
  if (!x.length || !y.length) return 0;
  const hits = x.filter((w) => y.some((v) => v === w || (w.length > 3 && v.length > 3 && (v.startsWith(w) || w.startsWith(v))))).length;
  return hits / x.length;
}

/** Likeness in either direction. A phone or account number says as much as a name. */
function sameWords(a: string, b: string): number {
  const long = (s: string) => new Set(s.replace(/[\s+-]/g, '').match(/\d{7,}/g) ?? []), x = long(a);
  return Math.max(nameLikeness(a, b), nameLikeness(b, a), [...long(b)].some((n) => x.has(n)) ? 1 : 0);
}

export interface Match { row: BankRow; occ: Occ; score: number }

/** Already ticked off with a known amount. Such a bill can still own a bank row. */
export const isDone = (o: Occ): boolean => o.status === 'paid' && !o.rec?.approx;
/** What the bank shows for a bill: the whole of it, or the last part when some was paid earlier. */
export const finalPayment = (o: Occ): Ore => (isDone(o) || o.status === 'paid' ? o.amount - partsSum(o.rec) : o.left);

/**
 * Pairs bank rows with bills. Name, amount and date must agree together: the same
 * amount alone is not proof, unless the date also fits closely. A bill that is already
 * ticked off only takes a row with exactly its amount.
 */
export function matchRows(rows: BankRow[], open: Occ[]): Match[] {
  const all: Match[] = [];
  for (const row of rows) {
    const shop = guessCategory(row.text)?.category;
    for (const occ of open) {
      if ((row.amount < 0) !== (occ.bill.kind === 'bill')) continue;
      const days = Math.min(...[occ.due, occ.payBy, occ.rec?.paidOn].filter((d) => !!d).map((d) => Math.abs(diffDays(d!, row.date))));
      if (days > 25) continue;
      const amount = Math.abs(row.amount), want = finalPayment(occ);
      const off = want ? Math.abs(amount - want) / want : 1;
      const like = nameLikeness(occ.bill.name, row.text);
      const exact = off < 0.0015;
      if (isDone(occ) && amount !== want) continue;
      let score = 0;
      if (exact) score += 50;
      else if (occ.bill.variable && off < 0.6) score += 25 - off * 20;
      else if (off < 0.12) score += 18;
      else continue;
      score += like * 45;
      score += Math.max(0, 15 - days * 1.2);
      if (!like && !(exact && days <= 6)) continue;
      // Spotify never pays the dentist, even when the amount happens to be the same.
      if (!like && shop && occ.bill.category && occ.bill.category !== 'ovrigt' && shop !== occ.bill.category) continue;
      if (score >= 50) all.push({ row, occ, score });
    }
  }
  all.sort((a, b) => b.score - a.score);
  const usedRows = new Set<string>(), usedOcc = new Set<string>(), out: Match[] = [];
  for (const m of all) {
    if (usedRows.has(m.row.hash) || usedOcc.has(m.occ.id)) continue;
    usedRows.add(m.row.hash); usedOcc.add(m.occ.id); out.push(m);
  }
  return out;
}

/** Weekends push bills later and salaries earlier, so the day seen most often wins, then the least pushed one. */
function usualDay(days: number[], income: boolean): number {
  const n = (d: number) => days.filter((x) => x === d).length;
  return [...days].sort((a, b) => n(b) - n(a) || (income ? b - a : a - b))[0];
}

export interface Recurring { text: string; amount: Ore; day: number; count: number; last: ISO; varies: boolean; income?: boolean; rows: SeenRow[] }
/** One payment behind a repeated bill. `txn` is set when it is already saved as a purchase. */
export interface SeenRow { date: ISO; amount: Ore; hash: string | null; txn: string | null }

/**
 * Purchases that are in the app already, typed in by hand or read from another kind of file
 * where the bank words things differently. `rows` are new, `file` is everything in the file.
 */
export function findTwins(rows: BankRow[], file: BankRow[], txns: Txn[]): { row: BankRow; txn: Txn }[] {
  const inFile = new Set(file.map((r) => r.hash)), byAmount = new Map<string, Txn[]>();
  for (const t of txns) {
    if (t.deletedAt || (t.hash && inFile.has(t.hash))) continue;
    const key = `${t.kind}${t.amount}`, list = byAmount.get(key);
    if (list) list.push(t); else byAmount.set(key, [t]);
  }
  const all: { row: BankRow; txn: Txn; score: number }[] = [];
  for (const row of rows) for (const txn of byAmount.get(`${row.amount < 0 ? 'expense' : 'income'}${Math.abs(row.amount)}`) ?? []) {
    // The fingerprint keeps the bank's own words, also when the user has written something else.
    const days = Math.abs(diffDays(txn.date, row.date)), like = Math.max(sameWords(txn.text, row.text), txn.hash ? sameWords(txn.hash.split('|')[2] ?? '', row.text) : 0);
    if (days > 4 || (txn.hash && !like) || (!like && days > 2)) continue;
    all.push({ row, txn, score: like * 10 - days });
  }
  const used = new Set<unknown>(), out: { row: BankRow; txn: Txn }[] = [];
  for (const { row, txn } of all.sort((a, b) => b.score - a.score)) if (!used.has(row) && !used.has(txn)) { used.add(row).add(txn); out.push({ row, txn }); }
  return out;
}

/** Rows that look like a monthly bill the user has not registered yet. With `today`, those that have stopped are left out. */
export function findRecurring(rows: (Pick<BankRow, 'date' | 'amount' | 'text'> & { hash?: string | null; txn?: string })[], known: string[], today?: ISO): Recurring[] {
  const groups = new Map<string, typeof rows>();
  for (const r of rows) {
    // Small sums from friends come back too, but they are not an income to plan with.
    if (r.amount >= 0 && r.amount < 100_000 && guessIncome(r.text) === 'annan-inkomst') continue;
    const name = words(r.text).slice(0, 2).join(' '), key = (r.amount > 0 ? '+' : '-') + name;
    if (name) groups.set(key, [...(groups.get(key) ?? []), r]);
  }
  const out: Recurring[] = [];
  for (const list of groups.values()) {
    const months = new Set(list.map((r) => r.date.slice(0, 7)));
    if (months.size < 2 || list.length !== months.size) continue;
    list.sort((a, b) => a.date.localeCompare(b.date));
    const gaps = list.slice(1).map((r, i) => diffDays(list[i].date, r.date));
    if (!gaps.every((g) => g >= 24 && g <= 38)) continue;
    const income = list[0].amount > 0, amounts = list.map((r) => Math.abs(r.amount));
    if (Math.max(...amounts) > Math.min(...amounts) * 1.6) continue;
    const last = list[list.length - 1];
    if (today && diffDays(last.date, today) > 62) continue; // one month may be missing from the file
    if (known.some((k) => nameLikeness(k, last.text) > 0.49)) continue;
    out.push({ text: last.text, amount: Math.abs(last.amount), day: usualDay(list.map((r) => parts(r.date)[2]), income), ...(income ? { income } : {}), count: list.length, last: last.date, rows: list.map((r) => ({ date: r.date, amount: Math.abs(r.amount), hash: r.hash ?? null, txn: r.txn ?? null })), varies: Math.max(...amounts) > Math.min(...amounts) * 1.03 });
  }
  return out.sort((a, b) => b.amount - a.amount);
}

/** "KORTKÖP 261205 GYMMET KARLSTAD AB" → "Gymmet Karlstad". */
export function tidyName(text: string): string {
  const s = text.replace(/[*#_]/g, ' ').split(/\s+/).filter((w) => w && !/^(kortköp|köp|autogiro|betalning|bg|pg|swish|överföring|ab|\d[\d-]{3,})$/i.test(w)).join(' ') || text.trim();
  return s === s.toUpperCase() ? s.toLowerCase().replace(/(^|[\s&-])(\p{L})/gu, (_, a: string, b: string) => a + b.toUpperCase()) : s;
}

/** The due date a payment belongs to: the one closest in time, in the month before, the same or the next. */
const dueNear = (date: ISO, day: number): ISO => [0, -1, 1].map((n) => addMonths(date, n, day)).sort((a, b) => Math.abs(diffDays(a, date)) - Math.abs(diffDays(b, date)))[0];

/**
 * The past of a repeated bill: every payment in the file on its own due date. Due dates after the
 * last payment that have already passed are not in the file, and nothing is said about them.
 */
export function historyOf(r: Recurring, today: ISO): { start: ISO; paid: { nominal: ISO; row: SeenRow }[]; unknown: ISO[] } {
  const paid = new Map<ISO, SeenRow>();
  for (const row of r.rows) { const nominal = dueNear(row.date, r.day); if (!paid.has(nominal)) paid.set(nominal, row); }
  const list = [...paid].map(([nominal, row]) => ({ nominal, row })).sort((a, b) => a.nominal.localeCompare(b.nominal)), unknown: ISO[] = [], last = list[list.length - 1].nominal;
  for (let n = 1, d = addMonths(last, 1, r.day); d < today; d = addMonths(last, ++n, r.day)) unknown.push(d);
  return { start: list[0].nominal, paid: list, unknown };
}

/** The bill a repeated bank row turns into. Streaming is drawn from the card, the rest is left for the user to pay. */
export function billFromRecurring(r: Recurring, rules: { match: string; category: string }[], today: ISO) {
  const guess = guessCategory(r.text, rules), category = guess && !INCOME_IDS.has(guess.category) ? guess.category : 'ovrigt';
  const { start } = historyOf(r, today);
  const terms = [{ start, unit: 'month' as const, every: 1, day: parts(start)[2] < r.day ? r.day : null, amount: r.amount }];
  if (r.income) return { kind: 'income' as const, name: guessIncome(r.text, rules) === 'lon' ? 'Lön' : tidyName(r.text), category: guessIncome(r.text, rules), method: 'autogiro' as const, autoMark: true, subscription: false, variable: r.varies, terms };
  const card = category === 'streaming';
  return {
    kind: 'bill' as const, name: /(^|\s)hyra(\s|$)|hyresavi/i.test(r.text) ? 'Hyra' : guess?.name ?? tidyName(r.text), category, method: card ? 'card' as const : 'manual' as const, autoMark: card, subscription: card, variable: r.varies, terms,
  };
}
