/**
 * Account statements as PDF. Many bank apps give nothing else on a phone.
 *
 * A row starts with a date and ends with one or more amounts. Which amount is the balance is
 * settled by arithmetic: it is the one that changes by exactly the other one from row to row.
 */
import { makeRows, newestBalance, type BankFile } from './bankfile.ts';
import { addDays, isISO, make, type ISO } from './dates.ts';
import { parseAmount, type Ore } from './money.ts';
import { toLines, type Cell, type PdfText } from './pdf.ts';

const MONTHS = ['jan', 'feb', 'mar', 'apr', 'maj', 'jun', 'jul', 'aug', 'sep', 'okt', 'nov', 'dec'];
const DATE = /^(?:(20\d{2})[-/.](\d{2})[-/.](\d{2})|(20\d{2})(\d{2})(\d{2})(?!\d)|(\d{2})-(\d{2})-(\d{2})(?!\d)|(\d{1,2})[/.](\d{1,2})[/.](20\d{2})|(\d{1,2})[ .]([a-z]{3})[a-z]*\.?(?: (20\d{2}))?(?![a-zåäö])|(\d{2})[-.](\d{2})(?![\d,.]))\s*/i;
const MONEY = /(?:^|\s)([-+\u2212\u2013]?\s?\d{1,3}(?:[ .\u00a0]\d{3})*,\d{2}|[-+\u2212\u2013]?\s?\d{4,},\d{2})\s?([-+])?(?:\s?(?:kr|sek))?$/i;
const TYPES = /^(?:kortköp|kortbetalning|kort|köp|autogiro|överföring|betalning|bg-bet\.?|pg-bet\.?|bankgiro|plusgiro|swish|e-faktura|insättning|uttag|lön|stående överföring|reservation|varuköp|debitering|utlandsköp)$/i;
const NOT_A_ROW = /^(?:ingående|utgående|summa|totalt?|saldo|att betala|föregående|förfallodag|period|kontoutdrag|överfört|transport)\b/i;

interface Line { date: { y: number | null; m: number; d: number }; text: string; amounts: { v: Ore; signed: boolean; x: number }[] }

function takeDate(s: string): { rest: string; date: Line['date'] } | null {
  const m = DATE.exec(s);
  if (!m) return null;
  const n = (i: number) => Number(m[i]);
  const date = m[1] ? { y: n(1), m: n(2), d: n(3) } : m[4] ? { y: n(4), m: n(5), d: n(6) } : m[7] ? { y: 2000 + n(7), m: n(8), d: n(9) } : m[10] ? { y: n(12), m: n(11), d: n(10) }
    : m[13] ? { y: m[15] ? n(15) : null, m: MONTHS.indexOf(m[14].toLowerCase()) + 1, d: n(13) } : { y: null, m: n(16), d: n(17) };
  return date.m >= 1 && date.m <= 12 && date.d >= 1 && date.d <= 31 ? { rest: s.slice(m[0].length), date } : null;
}

/** Splits one printed line into date, words and amounts, or null when it is not a row. */
function readLine(cells: Cell[]): Line | null {
  const first = takeDate(cells[0].text);
  if (!first) return null;
  let date = first.date;
  const words: string[] = [], amounts: Line['amounts'] = [];
  let left = [{ ...cells[0], text: first.rest }, ...cells.slice(1)].filter((c) => c.text.trim());
  // Booking day, transaction day and value day often stand side by side. The transaction day is the real one.
  for (let i = 0; i < 2 && left.length; i++) {
    const next = takeDate(left[0].text);
    if (!next) break;
    if (i === 0) date = next.date;
    left = [{ ...left[0], text: next.rest }, ...left.slice(1)].filter((c) => c.text.trim());
  }
  for (const c of [...left].reverse()) {
    let s = c.text.trim(), at = c.x2;
    if (!words.length) for (let m = MONEY.exec(s); m; m = MONEY.exec(s)) {
      const v = parseAmount(m[1].replace(/^([-+\u2212\u2013])\s/, '$1') + (m[2] === '-' ? '-' : ''));
      if (v === null) break;
      amounts.unshift({ v, signed: /[-+\u2212\u2013]/.test(m[0]), x: at });
      const width = (c.x2 - c.x) / Math.max(1, c.text.length);
      at -= m[0].length * width;
      s = s.slice(0, m.index).trim();
    }
    if (s && !/^(?:sek|kr)$/i.test(s)) words.unshift(s);
  }
  if (!amounts.length) return null;
  const real = words.filter((w) => /[a-zåäö]/i.test(w) && !TYPES.test(w));
  return { date, text: (real.length ? real : words).join(' ').trim(), amounts };
}

/** Amounts printed under each other share their right edge. Returns the edges from left to right. */
function columns(lines: Line[]): number[] {
  const found: { x: number; n: number }[] = [];
  for (const a of lines.flatMap((l) => l.amounts)) {
    const c = found.find((f) => Math.abs(f.x - a.x) < 14);
    if (c) { c.x = (c.x * c.n + a.x) / (c.n + 1); c.n++; } else found.push({ x: a.x, n: 1 });
  }
  // A single deposit in a month of purchases is still a column of its own.
  return found.sort((a, b) => b.n - a.n).slice(0, 5).map((f) => f.x).sort((a, b) => a - b);
}

export function readStatement(pdf: PdfText): BankFile {
  const lines: Line[] = [], heads: Cell[] = [], all: string[] = [];
  let skipped = 0;
  for (const page of pdf.pages) {
    const printed = toLines(page);
    printed.forEach((cells, i) => {
      all.push(cells.map((c) => c.text).join(' '));
      if (cells.length > 1) heads.push(...cells.filter((c) => /^(?:.*\b)?(?:belopp|saldo|uttag|insättning(?:ar)?|debet|kredit|ut|in)\b/i.test(c.text) && c.text.length < 40));
      const l = readLine(cells);
      if (!l) return;
      if (!/[a-zåäö]/i.test(l.text)) {
        // The name may stand on the line below when the first line only holds the kind of payment.
        const next = printed[i + 1];
        if (next && next[0].y - cells[0].y < 2.4 * cells[0].size && !takeDate(next[0].text) && /[a-zåäö]{2}/i.test(next[0].text)) l.text = next[0].text;
      }
      if (NOT_A_ROW.test(l.text)) { skipped++; return; }
      lines.push(l);
    });
  }
  const text = all.join('\n');
  // Rows without a year belong to the newest date that is written out in full.
  const full = [...text.matchAll(/\b(20\d{2})[-/.](\d{2})[-/.](\d{2})\b/g)].map((m) => make(+m[1], +m[2], +m[3])).filter(isISO).sort();
  const newest = full[full.length - 1] ?? null;
  const dateOf = ({ y, m, d }: Line['date']): ISO | null => {
    if (y) { const iso = make(y, m, d); return isISO(iso) ? iso : null; }
    if (!newest) return null;
    const year = Number(newest.slice(0, 4)), iso = make(year, m, d);
    const at = iso > addDays(newest, 40) ? make(year - 1, m, d) : iso;
    return isISO(at) ? at : null;
  };

  const cols = columns(lines), near = (x: number) => cols.reduce((best, c, i) => (Math.abs(c - x) < Math.abs(cols[best] - x) ? i : best), 0);
  const cell = (l: Line, c: number) => l.amounts.find((a) => near(a.x) === c && Math.abs(cols[c] - a.x) < 30) ?? null;
  const head = (c: number) => heads.filter((h) => h.x - 12 < cols[c] && h.x2 + 40 > cols[c]).sort((a, b) => Math.abs(a.x2 - cols[c]) - Math.abs(b.x2 - cols[c]))[0]?.text ?? '';

  // The balance column proves itself. Statements run in either direction.
  const steps = (bal: number, dir: 1 | -1) => {
    const out = new Map<Line, Ore>();
    for (let i = 0; i < lines.length; i++) {
      const now = cell(lines[i], bal), before = lines[i - dir] && cell(lines[i - dir], bal);
      if (now && before) out.set(lines[i], now.v - before.v);
    }
    return out;
  };
  let balance = -1, diff = new Map<Line, Ore>(), proof = 0;
  for (let c = 0; c < cols.length && cols.length > 1; c++) for (const dir of [1, -1] as const) {
    const s = steps(c, dir), hits = [...s].filter(([l, d]) => l.amounts.some((a) => near(a.x) !== c && Math.abs(a.v) === Math.abs(d))).length;
    if (hits > proof && hits >= s.size * 0.5) { balance = c; diff = s; proof = hits; }
  }
  if (balance < 0) balance = cols.findIndex((_, c) => /saldo/i.test(head(c)) && !/belopp/i.test(head(c)));
  if (balance < 0 && cols.length === 2 && lines.filter((l) => l.amounts.length === 2).length > lines.length * 0.8) balance = 1;

  const card = balance < 0 && /mastercard|\bvisa\b|kreditkort|kontokort|american express|kortfaktura|kreditgräns|kortnummer/i.test(text) && lines.filter((l) => l.amounts[l.amounts.length - 1].v > 0).length > lines.length / 2;
  const raw = lines.map((l) => {
    const date = dateOf(l.date);
    const c = cols.findIndex((_, i) => i !== balance && cell(l, i)), picked = card ? l.amounts[l.amounts.length - 1] : c >= 0 ? cell(l, c)! : null;
    if (!date || !picked || !picked.v) return null;
    let amount = picked.v;
    const d = diff.get(l);
    if (d !== undefined && Math.abs(d) === Math.abs(amount)) amount = d;
    else if (card) amount = -amount;
    else if (!picked.signed && /uttag|debet|\but\b/i.test(head(c)) && !/insättning|\/ ?in/i.test(head(c))) amount = -Math.abs(amount);
    return { date, amount, text: l.text };
  });
  const held = lines.flatMap((l, i) => (raw[i] ? [{ date: raw[i].date, balance: balance >= 0 ? cell(l, balance)?.v ?? null : null }] : []));
  return { rows: makeRows(raw.filter((r) => r !== null)), skipped: skipped + raw.filter((r) => r === null).length, balance: newestBalance(held) };
}
