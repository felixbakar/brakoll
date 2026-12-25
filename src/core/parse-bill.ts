import { addMonths, isISO, make, daysInMonth, nextWithDay, parts, type ISO } from './dates.ts';
import { parseAmount, type Ore } from './money.ts';
import { luhnValid, readGiro } from './ocr.ts';
import { guessCategory, guessSender } from './categories.ts';
import type { Unit } from './types.ts';

export interface ParsedBill {
  name: string;
  category: string | null;
  amount: Ore | null;
  due: ISO | null;
  ocr: string;
  giro: string;
  unit: Unit;
  every: number;
  /** Names of the fields that were found, for "vi hittade …". */
  found: string[];
}

const MONTH_WORDS: Record<string, number> = {
  jan: 1, januari: 1, feb: 2, februari: 2, mar: 3, mars: 3, apr: 4, april: 4, maj: 5, jun: 6, juni: 6,
  jul: 7, juli: 7, aug: 8, augusti: 8, sep: 9, sept: 9, september: 9, okt: 10, oktober: 10, nov: 11, november: 11, dec: 12, december: 12,
};

interface Hit<T> { value: T; at: number; end: number }

/** A date without a year means the closest one that has not long passed. */
function resolveYear(m: number, d: number, today: ISO): ISO | null {
  const [y] = parts(today);
  for (const year of [y, y + 1]) {
    if (m < 1 || m > 12 || d < 1 || d > daysInMonth(year, m)) continue;
    const iso = make(year, m, d);
    if (iso >= addMonths(today, -3)) return iso;
  }
  return null;
}

export function findDates(text: string, today: ISO): Hit<ISO>[] {
  const out: Hit<ISO>[] = [];
  const taken: [number, number][] = [];
  const add = (m: RegExpExecArray, iso: ISO | null) => {
    if (!iso || !isISO(iso)) return;
    const at = m.index, end = m.index + m[0].length;
    if (taken.some(([a, b]) => at < b && end > a)) return;
    taken.push([at, end]);
    out.push({ value: iso, at, end });
  };
  const each = (re: RegExp, fn: (m: RegExpExecArray) => ISO | null) => { let m; while ((m = re.exec(text))) add(m, fn(m)); };
  each(/(?<!\d)(20\d{2})[-/.](\d{1,2})[-/.](\d{1,2})(?!\d)/g, (m) => make(+m[1], +m[2], +m[3]));
  each(/(?<![\d-])(\d{1,2})[/.](\d{1,2})[/.-](20\d{2})(?!\d)/g, (m) => make(+m[3], +m[2], +m[1]));
  each(/(?<!\d)(\d{1,2})(?::?e)?\s+(januari|februari|mars|april|maj|juni|juli|augusti|september|oktober|november|december|jan|feb|mar|apr|jun|jul|aug|sept|sep|okt|nov|dec)\.?(?:\s+(20\d{2}))?(?![a-zåäö\d])/gi, (m) => {
    const month = MONTH_WORDS[m[2].toLowerCase()];
    return m[3] ? make(+m[3], month, +m[1]) : resolveYear(month, +m[1], today);
  });
  each(/(?<!\d)(2\d)-(\d{2})-(\d{2})(?!\d)/g, (m) => make(2000 + +m[1], +m[2], +m[3]));
  each(/(?<![\d])(20[2-4]\d)(0[1-9]|1[0-2])([0-2]\d|3[01])(?!\d)/g, (m) => make(+m[1], +m[2], +m[3]));
  each(/(?<![\d/.,-])(\d{1,2})\/(\d{1,2})(?![\d/])/g, (m) => resolveYear(+m[2], +m[1], today));
  // "den 27" alone means the next 27th.
  each(/(?<![a-zåäö])den\s+(\d{1,2})(?::?[ea])?(?![\d/.:-])(?!\s*(?:jan|feb|mar|apr|maj|jun|jul|aug|sep|okt|nov|dec))/gi, (m) => (+m[1] >= 1 && +m[1] <= 31 ? nextWithDay(+m[1], today) : null));
  return out.sort((a, b) => a.at - b.at);
}

/** Invoices often print a row of headings with the values on the row below. */
function readTable(text: string, today: ISO): { due: ISO | null; amount: Hit<Ore> | null } {
  const lines = text.split('\n');
  let at = 0;
  for (let i = 0; i + 1 < lines.length; at += lines[i].length + 1, i++) {
    const head = lines[i].toLowerCase(), row = lines[i + 1];
    if (/\d/.test(head) || !DUE_WORDS.test(head) || !SUM_WORDS.test(head)) continue;
    const start = at + lines[i].length + 1, dates = findDates(row, today);
    if (!dates.length) continue;
    const sums = [...row.matchAll(/(?<![\d.,-])\d{1,3}(?:[ \u00a0.]?\d{3})*[.,]\d{2}(?![\d-])/g)].filter((m) => !dates.some((d) => m.index < d.end && m.index + m[0].length > d.at));
    const last = sums[sums.length - 1], value = last ? parseAmount(last[0]) : null;
    return { due: dates.reduce((a, d) => (d.value > a ? d.value : a), dates[0].value), amount: value ? { value, at: start + last.index, end: start + last.index + last[0].length } : null };
  }
  return { due: null, amount: null };
}

const AMOUNT_RE = /(?<![\d.,-])(\d{1,3}(?:[ \u00a0.]\d{3})+(?:[.,:]\d{2})?|\d{1,7}(?:[.,:]\d{2})?)(?:\s*(kr|sek|kronor|:-))?(?![\d-])/gi;

function overlaps(at: number, end: number, blocks: { at: number; end: number }[]): boolean {
  return blocks.some((b) => at < b.end && end > b.at);
}

/** Distance from the closest earlier keyword, or a big number when there is none nearby. */
function distanceAfter(text: string, at: number, keyword: RegExp, reach = 60): number {
  const before = text.slice(Math.max(0, at - reach), at);
  let best = Infinity, m;
  const re = new RegExp(keyword.source, 'gi');
  while ((m = re.exec(before))) best = before.length - (m.index + m[0].length);
  return best;
}

const DUE_WORDS = /förfallodatum|förfallodag|förfaller|oss tillhanda(?: senast)?|betala(?:s)? senast|sista betalningsdag|sista betaldag|betalas? före|dras den/;
const SUM_WORDS = /att betala|summa(?: att betala)?|totalt|total|belopp(?: att betala)?|slutsumma|månadskostnad|pris/;
const ID_WORDS = /(?:faktura|kund|avtals|kontrakts|order|medlems|ärende|anläggnings)(?:nummer|nr|id)?/;
const OCR_WORDS = /ocr(?:[- ]?(?:nummer|nr|referens))?|betalningsreferens|referens(?:nummer|nr)?|meddelande|fakturanummer|fakturanr|faktura nr/;

/** Headings that come before the sender's name. */
const NOT_A_NAME = /^(påminnelse|betalningspåminnelse|inkassokrav|faktura[a-zåäö]*|förfall[a-zåäö]*|kund(?:nummer|nr)|period|moms|totalt|hyresavi|avi|räkning|kvitto|till|från|betalningsavsändare|betalningsmottagare|mottagare|avsändare|hej)\b/i;

function parseRule(text: string): { unit: Unit; every: number } | null {
  const t = text.toLowerCase();
  const has = (re: RegExp) => re.test(t);
  if (has(/varannan månad/)) return { unit: 'month', every: 2 };
  if (has(/varje månad|månadsvis|per månad|kr\/mån|varje mån\b|\/mån/)) return { unit: 'month', every: 1 };
  if (has(/kvartal/)) return { unit: 'month', every: 3 };
  if (has(/halvår/)) return { unit: 'month', every: 6 };
  if (has(/varje år|årsvis|per år|årligen/)) return { unit: 'month', every: 12 };
  if (has(/varannan vecka/)) return { unit: 'week', every: 2 };
  if (has(/varje vecka|per vecka/)) return { unit: 'week', every: 1 };
  return null;
}

/** The QR code standard on Swedish invoices ("Using QR") is a small JSON object. */
function parseUqr(text: string): ParsedBill | null {
  const m = text.match(/\{[^{}]*"uqr"[^{}]*\}/);
  if (!m) return null;
  try {
    const q = JSON.parse(m[0]) as Record<string, unknown>;
    const str = (k: string) => (q[k] === undefined || q[k] === null ? '' : String(q[k]));
    const ddt = str('ddt').replace(/\D/g, '');
    const due = ddt.length === 8 ? make(+ddt.slice(0, 4), +ddt.slice(4, 6), +ddt.slice(6, 8)) : null;
    const name = str('nme');
    const giro = readGiro((str('pt') === 'PG' ? 'pg ' : str('pt') === 'BG' ? 'bg ' : '') + str('acc'));
    const amount = str('due') ? Math.round(Number(str('due').replace(',', '.')) * 100) : null;
    return finish({
      name, category: guessCategory(name)?.category ?? null, amount: amount && Number.isFinite(amount) ? amount : null,
      due: due && isISO(due) ? due : null, ocr: str('iref'), giro: giro?.formatted ?? '', unit: 'once', every: 1, found: [],
    });
  } catch { return null; }
}

function finish(p: ParsedBill): ParsedBill {
  p.found = [p.name && 'namn', p.amount !== null && 'belopp', p.due && 'förfallodag', p.ocr && 'OCR', p.giro && 'giro'].filter(Boolean) as string[];
  return p;
}

/**
 * Reads a pasted invoice, a photographed one (via "Live Text") or a short note such as
 * "el 749 kr 28 dec varje månad".
 */
export function parseBill(raw: string, today: ISO): ParsedBill {
  const uqr = parseUqr(raw);
  if (uqr) return uqr;
  const text = raw.replace(/\r/g, '').replace(/[\u202f\u2007]/g, ' ');
  const blocks: { at: number; end: number }[] = [];
  const result: ParsedBill = { name: '', category: null, amount: null, due: null, ocr: '', giro: '', unit: 'once', every: 1, found: [] };

  // The machine-readable line at the bottom of a payment slip has everything in one place.
  const line = /#\s*(\d[\d ]{1,30}\d)\s*#\s*(\d{1,8})\s+(\d{2})\s+\d\s*>\s*([\d ]{2,10})\s*#\s*(\d{2})\s*#/.exec(text);
  if (line) {
    result.ocr = line[1].replace(/\s/g, '');
    result.amount = Number(line[2]) * 100 + Number(line[3]);
    const g = line[4].replace(/\s/g, '');
    result.giro = readGiro((line[5] === '41' || line[5] === '42' ? 'bg ' : 'pg ') + g)?.formatted ?? g;
    blocks.push({ at: line.index, end: line.index + line[0].length });
  }

  const dates = findDates(text, today);
  const scoredDates = dates.map((d) => ({ ...d, dist: distanceAfter(text, d.at, DUE_WORDS, 80) }));
  const byWord = scoredDates.filter((d) => d.dist < Infinity).sort((a, b) => a.dist - b.dist)[0];
  // Without a keyword the last date on an invoice is nearly always the due date.
  const fallback = [...dates].sort((a, b) => b.value.localeCompare(a.value))[0];
  const table = readTable(text, today);
  result.due = table.due ?? byWord?.value ?? fallback?.value ?? null;
  blocks.push(...dates);

  if (!result.giro) {
    const bg = /(?:bankgiro|bg)(?:nummer|nr)?[\s.:]*?(\d{3,4}\s?-\s?\d{4})(?!\d)/i.exec(text) ?? /(?<![\d-])(\d{3,4}-\d{4})(?![\d-])/.exec(text);
    const pg = /(?:plusgiro|pg)(?:nummer|nr)?[\s.:]*?(\d[\d ]{0,8}-\s?\d)(?!\d)/i.exec(text);
    const hit = bg ?? pg;
    if (hit) {
      result.giro = readGiro((bg ? 'bg ' : 'pg ') + hit[1])?.formatted ?? '';
      blocks.push({ at: hit.index, end: hit.index + hit[0].length });
    }
  }
  // Organisation and phone numbers look like amounts and OCR numbers but never are.
  for (const re of [/(?<!\d)\d{6}-\d{4}(?!\d)/g, /(?<!\d)0\d{1,3}[- ]\d{2,3}[ ]?\d{2}[ ]?\d{2}(?!\d)/g, /(?<!\d)\d{3} ?\d{2}(?= [A-ZÅÄÖ]{3,})/g]) {
    let m; while ((m = re.exec(text))) blocks.push({ at: m.index, end: m.index + m[0].length });
  }

  if (!result.ocr) {
    const cands: { v: string; dist: number; at: number; end: number }[] = [];
    const re = /(?<![\d-])(\d(?:[ ]?\d){3,24})(?![\d-])/g;
    let m;
    while ((m = re.exec(text))) {
      const at = m.index, end = at + m[0].length;
      if (overlaps(at, end, blocks)) continue;
      const v = m[1].replace(/\s/g, '');
      const dist = distanceAfter(text, at, OCR_WORDS, 40);
      if (dist === Infinity && !(v.length >= 8 && luhnValid(v))) continue;
      cands.push({ v, dist: dist + (luhnValid(v) ? 0 : 25), at, end });
    }
    cands.sort((a, b) => a.dist - b.dist || b.v.length - a.v.length);
    if (cands[0]) { result.ocr = cands[0].v; blocks.push(cands[0]); }
  }

  const amounts: { v: Ore; score: number; at: number; end: number }[] = [];
  let m;
  AMOUNT_RE.lastIndex = 0;
  while ((m = AMOUNT_RE.exec(text))) {
    const at = m.index, end = at + m[0].length;
    if (overlaps(at, end, blocks)) continue;
    const v = parseAmount(m[1]);
    if (v === null || v <= 0) continue;
    const near = distanceAfter(text, at, SUM_WORDS, 40);
    let score = 0;
    if (near < Infinity) score += 60 - near;
    if (m[2]) score += 30;
    if (/[.,:]\d{2}$/.test(m[1])) score += 15;
    if (distanceAfter(text, at, ID_WORDS, 25) < 12) score -= 70;
    if (m[1].length >= 6 && /^\d+$/.test(m[1])) score -= 25;
    if (/^\s*(kwh|%|st\b|öre|dagar|gb|mbit)/i.test(text.slice(end, end + 8))) score -= 80;
    amounts.push({ v, score, at, end });
  }
  if (table.amount) amounts.push({ v: table.amount.value, score: 1000, at: table.amount.at, end: table.amount.end });
  amounts.sort((a, b) => b.score - a.score || b.v - a.v);
  if (result.amount === null && amounts[0] && amounts[0].score > -20) { result.amount = amounts[0].v; }
  if (amounts[0]) blocks.push(amounts[0]);

  const rule = parseRule(text);
  if (rule) { result.unit = rule.unit; result.every = rule.every; }

  // The name printed at "Betalningsmottagare" beats every guess. A long text is a whole invoice, not a note.
  const payee = /^betalnings?mottagare: (.{3,48})$/im.exec(text)?.[1].trim() ?? '';
  const guess = (payee && guessCategory(payee, [], false)) || (text.length > 300 ? guessSender(text) : guessCategory(text, [], false));
  if (guess) { result.category = guess.category; if (guess.name) result.name = guess.name; }
  if (payee && !guess?.name) result.name = payee;
  if (!result.name || !text.trim().includes('\n')) {
    // A short note names the bill itself: whatever is left when the rest is removed.
    const rest = blankOut(text, blocks).split('\n')
      .map((l) => l.replace(/varannan månad|varje månad|per månad|varje kvartal|kvartal|varje halvår|halvår|varje år|per år|varannan vecka|varje vecka|\/mån|månadsvis/gi, ' ')
        .replace(/\b(kr|sek|kronor|den|sista|betala|senast|förfaller|ocr|bg|pg|bankgiro|plusgiro|autogiro|faktura|att|summa|belopp)\b/gi, ' ')
        .replace(/[#>:;|]/g, ' ').replace(/\s+/g, ' ').trim())
      .find((l) => /[a-zåäö]{2,}/i.test(l) && !NOT_A_NAME.test(l) && !/\d{4,}/.test(l));
    if (rest && rest.length <= 40) result.name = rest.replace(/[,.\-\s]+$/, '').replace(/^./, (c) => c.toUpperCase());
  }
  return finish(result);
}

function blankOut(text: string, blocks: { at: number; end: number }[]): string {
  const chars = [...text];
  // Positions are UTF-16 based; only rewrite when that is safe.
  if (chars.length !== text.length) return text;
  for (const b of blocks) for (let i = b.at; i < b.end; i++) if (chars[i] !== '\n') chars[i] = ' ';
  return chars.join('');
}
