import { guessCategory, INCOME_IDS } from './categories.ts';
import { addMonths, diffDays, isISO, make, parts, type ISO } from './dates.ts';
import { parseAmount, type Ore } from './money.ts';
import type { Occ } from './bills.ts';
import type { Txn } from './types.ts';

export interface BankRow { date: ISO; amount: Ore; text: string; hash: string }
export interface BankFile { rows: BankRow[]; skipped: number }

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
  const raw: Omit<BankRow, 'hash'>[] = [];
  let skipped = 0;
  for (const r of table.slice(head + 1)) {
    const date = readDate(r[dateCol] ?? '');
    let amount = amountCol >= 0 ? parseAmount(r[amountCol] ?? '') : null;
    if (amount === null && outCol >= 0) {
      const o = parseAmount(r[outCol] ?? ''), i = inCol >= 0 ? parseAmount(r[inCol] ?? '') : null;
      amount = o ? -Math.abs(o) : i ? Math.abs(i) : null;
    }
    if (!date || !amount) { skipped++; continue; }
    raw.push({ date, amount, text: textCols.map((c) => r[c] ?? '').find((s) => /[a-zåäö0-9]/i.test(s)) ?? '' });
  }
  return { rows: makeRows(raw), skipped };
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

export interface Match { row: BankRow; occ: Occ; score: number }

/** Already ticked off with a known amount. Such a bill can still own a bank row. */
export const isDone = (o: Occ): boolean => o.status === 'paid' && !o.rec?.approx;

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
      const amount = Math.abs(row.amount), want = isDone(occ) ? occ.amount : occ.left;
      const off = want ? Math.abs(amount - want) / want : 1;
      const like = nameLikeness(occ.bill.name, row.text);
      const exact = off < 0.0015;
      if (isDone(occ) && amount !== occ.amount) continue;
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

export interface Recurring { text: string; amount: Ore; day: number; count: number; last: ISO; varies: boolean }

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
    const days = Math.abs(diffDays(txn.date, row.date)), like = Math.max(nameLikeness(txn.text, row.text), nameLikeness(row.text, txn.text));
    if (days > 4 || (txn.hash && !like) || (!like && days > 2)) continue;
    all.push({ row, txn, score: like * 10 - days });
  }
  const used = new Set<unknown>(), out: { row: BankRow; txn: Txn }[] = [];
  for (const { row, txn } of all.sort((a, b) => b.score - a.score)) if (!used.has(row) && !used.has(txn)) { used.add(row).add(txn); out.push({ row, txn }); }
  return out;
}

/** Rows that look like a monthly bill the user has not registered yet. With `today`, those that have stopped are left out. */
export function findRecurring(rows: Pick<BankRow, 'date' | 'amount' | 'text'>[], known: string[], today?: ISO): Recurring[] {
  const groups = new Map<string, typeof rows>();
  for (const r of rows) {
    if (r.amount >= 0) continue;
    const key = words(r.text).slice(0, 2).join(' ');
    if (key) groups.set(key, [...(groups.get(key) ?? []), r]);
  }
  const out: Recurring[] = [];
  for (const list of groups.values()) {
    const months = new Set(list.map((r) => r.date.slice(0, 7)));
    if (months.size < 2 || list.length !== months.size) continue;
    list.sort((a, b) => a.date.localeCompare(b.date));
    const gaps = list.slice(1).map((r, i) => diffDays(list[i].date, r.date));
    if (!gaps.every((g) => g >= 24 && g <= 38)) continue;
    const amounts = list.map((r) => -r.amount);
    if (Math.max(...amounts) > Math.min(...amounts) * 1.6) continue;
    const last = list[list.length - 1];
    if (today && diffDays(last.date, today) > 62) continue; // one month may be missing from the file
    if (known.some((k) => nameLikeness(k, last.text) > 0.49)) continue;
    out.push({ text: last.text, amount: -last.amount, day: parts(last.date)[2], count: list.length, last: last.date, varies: Math.max(...amounts) > Math.min(...amounts) * 1.03 });
  }
  return out.sort((a, b) => b.amount - a.amount);
}

/** "KORTKÖP 261205 GYMMET KARLSTAD AB" → "Gymmet Karlstad". */
export function tidyName(text: string): string {
  const s = text.replace(/[*#_]/g, ' ').split(/\s+/).filter((w) => w && !/^(kortköp|köp|autogiro|betalning|bg|pg|swish|överföring|ab|\d[\d-]{3,})$/i.test(w)).join(' ') || text.trim();
  return s === s.toUpperCase() ? s.toLowerCase().replace(/(^|[\s&-])(\p{L})/gu, (_, a: string, b: string) => a + b.toUpperCase()) : s;
}

/** The bill a repeated bank row turns into. Streaming is drawn from the card, the rest is left for the user to pay. */
export function billFromRecurring(r: Recurring, rules: { match: string; category: string }[], today: ISO) {
  const guess = guessCategory(r.text, rules), category = guess && !INCOME_IDS.has(guess.category) ? guess.category : 'ovrigt';
  let n = 1, start = addMonths(r.last, n, r.day);
  while (start < today) start = addMonths(r.last, ++n, r.day);
  const card = category === 'streaming';
  return {
    kind: 'bill' as const, name: guess?.name ?? tidyName(r.text), category, method: card ? 'card' as const : 'manual' as const, autoMark: card, subscription: card, variable: r.varies,
    terms: [{ start, unit: 'month' as const, every: 1, day: parts(start)[2] < r.day ? r.day : null, amount: r.amount }],
  };
}
