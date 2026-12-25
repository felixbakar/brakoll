import { occurrences, overdue, yearlyCost, type Occ, type RecMap } from './bills.ts';
import { allCategories, categoryOf, guessCategory } from './categories.ts';
import { addDays, addMonthKey, addMonths, daysInMonth, diffDays, formatDateShort, isISO, make, monthName, weekday, type ISO, type MonthKey } from './dates.ts';
import { mineOf } from './economy.ts';
import { formatKr, formatNumber, type Ore } from './money.ts';
import { periodOf, periodRange } from './period.ts';
import type { Bill, Data, Txn } from './types.ts';

/**
 * Search that also answers questions: "mat i november", "obetalda", "över 500 kr i år",
 * "när betalade jag hyran". What is recognised is taken out of the text, one kind at a time,
 * and what is left are names to look for.
 */
export interface Ask {
  from: ISO | null; to: ISO | null;
  /** "i november", "senaste 30 dagarna". Empty when no time was mentioned. */
  when: string;
  min: Ore | null; max: Ore | null;
  status: 'open' | 'overdue' | 'paid' | null;
  kind: 'bill' | 'buy' | 'income' | 'sub' | null;
  /** Most expensive first. */
  big: boolean;
  /** Bare numbers: an amount, an OCR number or a part of a name. */
  nums: { ore: Ore | null; digits: string }[];
  /** Names to look for. Every word in a group must match, and one group is enough. */
  groups: { fold: string; text: string }[][];
}

const FOLD: Record<string, string> = { å: 'a', ä: 'a', ö: 'o', é: 'e', è: 'e', ü: 'u', á: 'a', à: 'a' };
/** Lower case without dots and accents. Every letter keeps its place in the text. */
export const fold = (s: string): string => s.normalize('NFC').replace(/[\u00a0\u202f]/g, ' ').replace(/./gu, (c) => { const l = c.toLowerCase(); return l.length === c.length ? FOLD[l] ?? l : c; });

const MON = '(?:januari|jan|februari|feb|mars|mar|april|apr|maj|juni|jun|juli|jul|augusti|aug|september|sept|sep|oktober|okt|november|nov|december|dec)';
const monthNo = (w: string) => ['jan', 'feb', 'mar', 'apr', 'maj', 'jun', 'jul', 'aug', 'sep', 'okt', 'nov', 'dec'].indexOf(w.slice(0, 3)) + 1;
const COUNT: Record<string, number> = { en: 1, ett: 1, tva: 2, tre: 3, fyra: 4, fem: 5, sex: 6, sju: 7, atta: 8, nio: 9, tio: 10, tolv: 12, hundra: 100, tusen: 1000 };
const N = '(\\d+|en|ett|tva|tre|fyra|fem|sex|sju|atta|nio|tio|tolv)';
const NUM = '(\\d{1,3}(?: \\d{3})+(?:[.,]\\d{1,2})?|\\d+(?:[.,]\\d{1,2})?|tusen|hundra)';
const UNIT = '(?: ?(?:kr|kronor|sek|:-)(?![a-z0-9]))';
const DAYS = ['mandag', 'tisdag', 'onsdag', 'torsdag', 'fredag', 'lordag', 'sondag'];
const toOre = (s: string): Ore => COUNT[s] ? COUNT[s] * 100 : Math.round(Number(s.replace(/ /g, '').replace(',', '.')) * 100);
const isYear = (s: string, today: ISO) => /^20\d\d$/.test(s) && Number(s) <= Number(today.slice(0, 4)) + 2;

/** Words that carry no meaning of their own in a question. */
const EMPTY = new Set(('hur vad var vem vilka vilken vilket nar mycket manga har hade jag vi du den det de dem detta denna dessa har dar som pa i av till fran for att med om ar blir blev var ska skulle kan kommer visa sok hitta alla allt all min mitt mina mig man en ett kostar kostade kosta kostnad kostat '
  + 'lade lagt lagger lagga la gick gar ga ut ta tar tog in gjort gjorde betala betalar betalas pengar kr kronor sek per ar manad manaden vecka veckan dag snitt snittet genomsnitt gang ganger antal totalt total summa summan ihop sammanlagt nasta senaste sist sista senast nu just egentligen ens bara mest '
  + 'borde behover maste fick fa far faktura fakturan fakturor under over sedan').split(' '));

interface Span { from: ISO; to: ISO; when: string; at: number; end: number }

export function ask(input: string, today: ISO, startDay = 1): Ask {
  const text = input.normalize('NFC'), out: Ask = { from: null, to: null, when: '', min: null, max: null, status: null, kind: null, big: false, nums: [], groups: [] };
  let s = fold(text);
  /** Finds a pattern as whole words and blanks it out, so that nothing reads it twice. */
  const take = (source: string, use: (m: RegExpExecArray) => boolean | void) => {
    const re = new RegExp(`(?<![a-z0-9])${source}(?![a-z0-9])`, 'g');
    for (let m = re.exec(s); m; m = re.exec(s)) if (use(m) !== false) s = s.slice(0, m.index) + ' '.repeat(m[0].length) + s.slice(m.index + m[0].length);
  };
  const year = Number(today.slice(0, 4)), cur = periodOf(today, startDay);
  // Asked first, because it decides whether "januari" is the last one or the next one.
  take('(?:obetal[a-z]*|inte (?:ar )?betal[a-z]*|ej betal[a-z]*|(?:kvar )?att betala|kvar|ska (?:jag )?betalas?)', () => { out.status = 'open'; });
  take('(?:forsena[a-z]*|missa[td]e?|forfall(?:na|en|it))', () => { out.status = 'overdue'; });
  const ahead = out.status === 'open' || /(?<![a-z])(nasta|kommande|kommer)(?![a-z])/.test(s);

  // Amounts with a word or a unit that says so.
  const later = `(?! ?${MON})`;
  take(`(?:mellan|fran) ${NUM}${UNIT}? (?:och|till|-) ${NUM}${UNIT}?${later}`, (m) => { if (isYear(m[1], today) && isYear(m[2], today)) return false; out.min = toOre(m[1]); out.max = toOre(m[2]); });
  take(`${NUM} ?- ?${NUM}${UNIT}`, (m) => { out.min = toOre(m[1]); out.max = toOre(m[2]); });
  take(`(over|mer an|dyrare an|storre an|hogre an|minst|atminstone) ${NUM}${UNIT}?${later}`, (m) => { out.min = toOre(m[2]) + (/minst/.test(m[1]) ? 0 : 1); });
  take(`(under|mindre an|billigare an|lagre an|hogst|max) ${NUM}(${UNIT}?)${later}`, (m) => { if (isYear(m[2], today) && !m[3]) return false; out.max = toOre(m[2]) - (/hogst|max/.test(m[1]) ? 0 : 1); });
  s = s.replace(/([<>])(=?) ?(\d+(?:[.,]\d{1,2})?)/g, (all, sign, eq, n) => { if (sign === '>') out.min = toOre(n) + (eq ? 0 : 1); else out.max = toOre(n) - (eq ? 0 : 1); return ' '.repeat(all.length); });

  const spans: Span[] = [];
  const span = (m: RegExpExecArray, from: ISO, to: ISO, when: string) => { spans.push({ from, to, when, at: m.index, end: m.index + m[0].length }); };
  const day = (m: RegExpExecArray, d: ISO, when = `den ${formatDateShort(d)}${d.slice(0, 4) === today.slice(0, 4) ? '' : ` ${d.slice(0, 4)}`}`) => span(m, d, d, when);
  const month = (m: RegExpExecArray, key: MonthKey) => { const r = periodRange(key, startDay); span(m, r.from, r.to, `i ${monthName(key, today)}`); };
  const whole = (m: RegExpExecArray, y: number) => span(m, `${y}-01-01`, `${y}-12-31`, y === year ? 'i år' : `${y}`);
  const near = (mo: number, d: number): ISO => { const last = make(year, mo, Math.min(d, daysInMonth(year, mo))); return !ahead && last > today ? make(year - 1, mo, Math.min(d, daysInMonth(year - 1, mo))) : ahead && last < today ? make(year + 1, mo, Math.min(d, daysInMonth(year + 1, mo))) : last; };
  take('(\\d{4}-\\d{2}-\\d{2})', (m) => { if (!isISO(m[1])) return false; day(m, m[1]); });
  take('(20\\d\\d)-(0[1-9]|1[0-2])', (m) => month(m, `${m[1]}-${m[2]}`));
  take(`(\\d{1,2})(?::?[ae])? (${MON})\\.?(?: (20\\d\\d))?`, (m) => {
    const d = Number(m[1]), mo = monthNo(m[2]); if (d < 1 || d > 31) return false;
    day(m, m[3] ? make(Number(m[3]), mo, Math.min(d, daysInMonth(Number(m[3]), mo))) : near(mo, d));
  });
  take('(\\d{1,2})/(\\d{1,2})(?:[/ ](20\\d\\d))?', (m) => {
    const d = Number(m[1]), mo = Number(m[2]); if (d < 1 || d > 31 || mo < 1 || mo > 12) return false;
    day(m, m[3] ? make(Number(m[3]), mo, Math.min(d, daysInMonth(Number(m[3]), mo))) : near(mo, d));
  });
  take(`(?:i )?(${MON})s?\\.?(?: ?(20\\d\\d)| ?[-'](\\d\\d)| (i fjol|ifjol|forra aret))?`, (m) => {
    const mo = String(monthNo(m[1])).padStart(2, '0'), y = m[2] ? Number(m[2]) : m[3] ? 2000 + Number(m[3]) : m[4] ? year - 1 : 0;
    let key = `${y || cur.slice(0, 4)}-${mo}`;
    if (!y && !ahead && key > cur) key = addMonthKey(key, -12);
    if (!y && ahead && key < cur) key = addMonthKey(key, 12);
    month(m, key);
  });
  take('(?:i dag|idag)', (m) => day(m, today, 'i dag'));
  take('(?:i gar|igar)', (m) => day(m, addDays(today, -1), 'i går'));
  take('(?:i forrgar|iforrgar)', (m) => day(m, addDays(today, -2), 'i förrgår'));
  take('(?:i morgon|imorgon|imorron)', (m) => day(m, addDays(today, 1), 'i morgon'));
  take(`i (${DAYS.join('|')})s`, (m) => day(m, addDays(today, -((weekday(today) - DAYS.indexOf(m[1]) + 5) % 7 + 1)), `i ${['måndags', 'tisdags', 'onsdags', 'torsdags', 'fredags', 'lördags', 'söndags'][DAYS.indexOf(m[1])]}`));
  const monday = addDays(today, 1 - weekday(today));
  take('(?:den har veckan|denna vecka|i veckan|nuvarande vecka)', (m) => span(m, monday, addDays(monday, 6), 'den här veckan'));
  take('forra veckan', (m) => span(m, addDays(monday, -7), addDays(monday, -1), 'förra veckan'));
  take('nasta vecka', (m) => span(m, addDays(monday, 7), addDays(monday, 13), 'nästa vecka'));
  take('(?:den har manaden|denna manad|i manaden|nuvarande manad)', (m) => month(m, cur));
  take('forra manaden', (m) => month(m, addMonthKey(cur, -1)));
  take('nasta manad', (m) => month(m, addMonthKey(cur, 1)));
  take('(?:i ar|det har aret|detta ar)', (m) => whole(m, year));
  take('(?:i fjol|ifjol|forra aret)', (m) => whole(m, year - 1));
  take('nasta ar', (m) => whole(m, year + 1));
  take(`(?:de |den |det )?(senaste|sista|kommande|narmaste)? ?(?:${N} )?(dag|veck|manad|ar)(?:arna|en|orna|erna|ar|or|er|an|a|et)?`, (m) => {
    const n = m[2] ? COUNT[m[2]] ?? Number(m[2]) : 1, back = !m[1] || m[1][0] === 's', unit = m[3] === 'veck' ? 'vecka' : m[3];
    if (!n || n > 1000 || (!m[2] && (unit === 'dag' || !m[1]))) return false;
    const move = (k: number) => unit === 'dag' ? addDays(today, k * n) : unit === 'vecka' ? addDays(today, 7 * k * n) : addMonths(today, (unit === 'ar' ? 12 : 1) * k * n);
    const many = { dag: ['dagen', 'dagarna'], vecka: ['veckan', 'veckorna'], manad: ['månaden', 'månaderna'], ar: ['året', 'åren'] }[unit]!, name = n === 1 ? many[0] : `${n} ${many[1]}`;
    if (back) span(m, addDays(move(-1), 1), today, `senaste ${name}`); else span(m, today, move(1), `kommande ${name}`);
  });
  take("(?:i |pa )?(var|sommar|somra|host|vinter|vintra)(?:en|n|s|as)?(?: (20\\d\\d))?", (m) => {
    if (m[0] === 'var') return false; // "var" is also "where"
    const [first, count, name] = m[1] === 'var' ? [3, 3, 'under våren'] : m[1][0] === 's' ? [6, 3, 'under sommaren'] : m[1] === 'host' ? [9, 3, 'under hösten'] : [12, 3, 'under vintern'];
    let y = m[2] ? Number(m[2]) : year; const at = (n: number) => make(n, first, 1);
    if (!m[2] && !ahead && at(y) > today) y--;
    span(m, at(y), addDays(addMonths(at(y), count), -1), `${name}${y === year ? '' : ` ${y}`}`);
  });
  take('(20\\d\\d)', (m) => { if (!isYear(m[1], today)) return false; whole(m, Number(m[1])); });

  if (spans.length) {
    spans.sort((a, b) => a.at - b.at);
    const a = spans[0], b = spans[spans.length - 1], before = s.slice(0, a.at), strip = (w: string) => w.replace(/^(i|den|under) /, '');
    const lead = /(sedan|fran och med|fran|efter|fore|innan|till och med|tills|till|mellan) *$/.exec(before)?.[1];
    const joined = spans.length > 1 && (/(?<![a-z])(och|till|-)(?![a-z])/.test(s.slice(a.end, b.at)) || lead === 'mellan');
    if (joined) { out.from = a.from < b.from ? a.from : b.from; out.to = a.to > b.to ? a.to : b.to; out.when = `${strip(a.when)} till ${strip(b.when)}`; }
    // "november i år": the shorter time is the one that was meant.
    else if (spans.length > 1) { const n = [...spans].sort((x, y) => diffDays(x.from, x.to) - diffDays(y.from, y.to))[0]; out.from = n.from; out.to = n.to; out.when = n.when; }
    else if (lead && /^(sedan|fran|efter)/.test(lead)) { out.from = lead === 'efter' ? addDays(a.to, 1) : a.from; out.to = out.from > today ? null : today; out.when = `${lead === 'efter' ? 'efter' : 'sedan'} ${strip(a.when)}`; }
    else if (lead && /^(fore|innan|till)/.test(lead)) { out.to = /^till/.test(lead) ? a.to : addDays(a.from, -1); out.when = `${/^till/.test(lead) ? 'till och med' : 'före'} ${strip(a.when)}`; }
    else { out.from = a.from; out.to = a.to; out.when = a.when; }
    if (lead) s = s.slice(0, a.at - (before.length - before.lastIndexOf(lead))) + ' '.repeat(before.length - before.lastIndexOf(lead)) + s.slice(a.at);
    if (joined) s = s.slice(0, a.end) + s.slice(a.end, b.at).replace(/(och|till|-)/g, (w) => ' '.repeat(w.length)) + s.slice(b.at);
  }

  take(`${NUM}${UNIT}`, (m) => { const n = toOre(m[1]); if (out.min === null && out.max === null) { out.min = n; out.max = /[.,]/.test(m[1]) ? n : n + 99; } });
  take('(?:betald[a-z]*|betalat|betalade|betalt)', () => { out.status ??= 'paid'; });
  take('(?:abonnemang(?:en|et)?|prenumeration(?:er|en|erna)?)', () => { out.kind = 'sub'; });
  take('(?:rakning(?:ar|en|arna)?)', () => { out.kind ??= 'bill'; });
  take('(?:kop|kopen|kopt|kopte|handlat|handlade|handla|utgift(?:er|en|erna)?|inkop(?:en)?)', () => { out.kind ??= 'buy'; });
  take('(?:inkomst(?:er|en|erna)?|tjanat|tjanade|insattning(?:ar|en|arna)?)', () => { out.kind = 'income'; });
  take('(?:dyrast[ea]?|storst[ea]?|hogst[ea]?)', () => { out.big = true; });
  take('(\\d+(?:-\\d+)+)', (m) => { out.nums.push({ ore: null, digits: m[1].replace(/\D/g, '') }); });
  take(`${NUM.replace('|tusen|hundra', '')}`, (m) => { out.nums.push({ ore: toOre(m[1]), digits: m[1].replace(/\D/g, '') }); });

  const word = /[a-z0-9&+]+(?:['.:-][a-z0-9&+]+)*/g;
  const read = (keep: boolean) => {
    const groups: Ask['groups'] = [[]];
    for (const m of s.matchAll(word)) {
      if (m[0] === 'och' || m[0] === 'eller') { if (groups[groups.length - 1].length) groups.push([]); continue; }
      if (keep || !EMPTY.has(m[0])) groups[groups.length - 1].push({ fold: m[0], text: text.slice(m.index, m.index + m[0].length) });
    }
    return groups.filter((g) => g.length);
  };
  out.groups = read(false);
  // "Per" is a name when nothing else was asked for.
  if (!out.groups.length && !out.when && out.min === null && out.max === null && !out.status && !out.kind && !out.big && !out.nums.length) out.groups = read(true);
  return out;
}

/** How many letters differ, counting two swapped letters as one. Anything above `most` means "too many". */
export function apart(a: string, b: string, most: number): number {
  if (Math.abs(a.length - b.length) > most) return most + 1;
  let two: number[] = [], one = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const row = [i];
    for (let j = 1; j <= b.length; j++) {
      let v = Math.min(row[j - 1] + 1, one[j] + 1, one[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) v = Math.min(v, two[j - 2] + 1);
      row.push(v);
    }
    two = one; one = row;
  }
  return one[b.length];
}

const words = (s: string): string[] => fold(s).match(/[a-z0-9&+]+(?:['.:-][a-z0-9&+]+)*/g) ?? [];
/** "hyran" → hyra, "elen" → el, "försäkringarna" → försäkring. */
const forms = (w: string): string[] => {
  const out = [w];
  for (const end of ['arna', 'erna', 'orna', 'ens', 'en', 'et', 'ar', 'er', 'or', 'n', 't', 's']) if (w.endsWith(end) && w.length - end.length >= (end.length > 1 ? 2 : 3)) { const stem = w.slice(0, -end.length); out.push(stem); if (stem.length > 2) out.push(stem + 'a'); }
  return out;
};

const METHODS = { manual: '', efaktura: 'e-faktura efaktura', autogiro: 'autogiro', card: 'kort', swish: 'swish' } as const;

export interface Found {
  ask: Ask;
  /** "Mat i november" */
  title: string;
  /** Bills whose name, note or number matched. */
  bills: Bill[];
  occs: Occ[]; buys: Txn[]; incomes: Occ[]; got: Txn[];
  /** My cost, counted like everywhere else in the app: bills that are not skipped, and purchases. */
  cost: Ore; income: Ore;
  /** Bills in the answer that are still to be paid. */
  unpaid: Ore;
  perMonth: Ore | null;
  months: { key: MonthKey; value: Ore }[];
  /** Said out loud when the search had to guess. */
  note: string | null;
  /** There is more before the time that was looked at. */
  older: boolean;
  /** Some bills or purchases are shared, and only my part is counted. */
  shared: boolean;
  /** The question without its time and limits, to ask it again about another month. */
  base: string;
  /** When that one bill was last paid. */
  lastPaid: ISO | null;
  /** What one bill costs in a year, when the question was about that one. */
  yearly: Ore | null;
}

type Match = (names: string[], cat: string) => boolean;

/** Turns each word into a test. Exact names win over parts of names, and those over spelling mistakes. */
function matcher(q: Ask, d: Data, vocabulary: Set<string>, catWords: Map<string, string[]>): { test: Match; note: string | null; names: string[] } {
  const known = [...vocabulary], cats = [...catWords], notes: string[] = [], names: string[] = [];
  const one = ({ fold: w, text }: { fold: string; text: string }): Match => {
    const f = forms(w), ids = new Set(cats.filter(([, l]) => l.some((c) => f.includes(c) || (w.length > 3 && c.startsWith(w)))).map(([id]) => id));
    const like = (t: string) => f.includes(t) || (w.length > 2 && t.startsWith(w)) || (w.length > 3 && t.includes(w)) || f.some((x) => (x.length > 3 && t.startsWith(x)) || (x.length > 4 && t.includes(x)));
    if (ids.size || known.some(like)) { names.push(ids.size === 1 && !known.some(like) ? categoryOf([...ids][0], d.settings.categories).name : text); return (l, cat) => ids.has(cat) || l.some(like); }
    if (known.some((t) => t.includes(w))) { names.push(text); return (l) => l.some((t) => t.includes(w)); }
    const most = w.length > 6 ? 2 : w.length > 3 ? 1 : 0;
    if (most) {
      let best = most + 1, hit = '';
      for (const t of [...known, ...cats.flatMap(([, l]) => l)]) for (const x of [t, t.slice(0, w.length)]) { const n = x.length > 2 ? apart(w, x, most) : best; if (n < best) { best = n; hit = x === t ? t : x; } }
      if (hit) {
        const id = cats.filter(([, l]) => l.includes(hit)).map(([c]) => c), full = known.find((t) => t.startsWith(hit)) ?? hit;
        notes.push(`Visar träffar för ”${full}”.`); names.push(full);
        return (l, cat) => id.includes(cat) || l.some((t) => t.startsWith(hit));
      }
    }
    const guess = guessCategory(text, d.settings.rules)?.category;
    if (guess) { const name = categoryOf(guess, d.settings.categories).name; notes.push(`Inget heter ”${text}”. Här är allt i ${name}.`); names.push(name); return (_, cat) => cat === guess; }
    names.push(text);
    return () => false;
  };
  const tests = q.groups.map((g) => g.map(one));
  return { test: (l, cat) => !tests.length || tests.some((g) => g.every((t) => t(l, cat))), note: notes.join(' ') || null, names };
}

const cap = (s: string) => s.replace(/^./, (c) => c.toUpperCase());
const total = <T>(l: T[], f: (x: T) => Ore) => l.reduce((a, x) => a + f(x), 0);

export function find(input: string, d: Data, recs: RecMap, today: ISO, all = false): Found | null {
  const q = ask(input, today, d.settings.periodDay);
  if (fold(input).trim().length < 2) return null;
  const live = d.bills.filter((b) => !b.deletedAt), txns = d.txns.filter((t) => !t.deletedAt);
  const catWords = new Map(allCategories(d.settings.categories).map((c) => [c.id, words(c.name).filter((w) => w !== 'och')]));
  const ofBill = new Map(live.map((b) => [b.id, words(`${b.name} ${b.note} ${b.shareWith} ${METHODS[b.method]}`)])), cache = new Map<string, string[]>();
  const ofTxn = (t: Txn) => { const k = `${t.text} ${t.shareWith ?? ''}`; let l = cache.get(k); if (!l) cache.set(k, l = words(k)); return l; };
  const { test, note, names } = matcher(q, d, new Set([...ofBill.values()].flat().concat(txns.flatMap(ofTxn))), catWords);

  const long = q.nums.filter((n) => n.digits.length > 3).map((n) => n.digits);
  const byCode = (b: Bill) => long.some((n) => `${b.ocr}|${b.giro}`.replace(/[^\d|]/g, '').includes(n));
  const named = live.filter((b) => (q.groups.length ? test(ofBill.get(b.id)!, b.category) : q.nums.length > 0) && (!q.nums.length || byCode(b) || q.nums.every((n) => ofBill.get(b.id)!.includes(n.digits))));
  const wanted = q.groups.length ? live.filter((b) => test(ofBill.get(b.id)!, b.category)) : live;
  const exact = (q.min !== null && q.max !== null && q.max - q.min < 100) || q.nums.length > 0;
  const near = (n: Ore) => (v: Ore) => (n % 100 ? v === n : v >= n && v < n + 100);
  // Limits are about the amount on the row. A certain amount may also be my part of it.
  const fits = (amounts: Ore[], l: string[], coded: boolean) => (exact && !q.nums.length ? amounts : amounts.slice(0, 1)).some((v) => v >= (q.min ?? v) && v <= (q.max ?? v))
    && (coded || q.nums.every((n) => (n.ore !== null && amounts.some(near(n.ore))) || l.includes(n.digits)));

  let first = today;
  for (const b of live) if (b.terms[0].start < first) first = b.terms[0].start;
  for (const t of txns) if (t.date < first) first = t.date;
  const open = q.status === 'open' || q.status === 'overdue', loose = !q.when;
  const pick = (from: ISO, to: ISO) => {
    const seen = open && loose ? [...overdue(d.bills, recs, today).filter((o) => wanted.includes(o.bill)), ...(q.status === 'open' ? occurrences(wanted, recs, today, to, today) : [])] : occurrences(wanted, recs, from, to, today);
    const occs = seen.filter((o) => o.status !== 'skipped' && (q.kind !== 'sub' || o.bill.subscription) && fits([o.amount, o.mine], ofBill.get(o.bill.id)!, byCode(o.bill))
      && (q.status === 'paid' ? o.status === 'paid' : q.status === 'overdue' ? o.status === 'overdue' : q.status === 'open' ? o.status !== 'paid' && o.bill.kind === 'bill' : true));
    const buys = open || q.kind === 'bill' || q.kind === 'sub' ? [] : txns.filter((t) => t.date >= from && t.date <= to && test(ofTxn(t), t.category) && fits([t.amount, mineOf(t)], ofTxn(t), false));
    return {
      occs: q.kind === 'buy' || q.kind === 'income' ? [] : occs.filter((o) => o.bill.kind === 'bill'), incomes: q.kind && q.kind !== 'income' ? [] : occs.filter((o) => o.bill.kind === 'income'),
      buys: q.kind === 'income' ? [] : buys.filter((t) => t.kind === 'expense'), got: q.kind && q.kind !== 'income' ? [] : buys.filter((t) => t.kind === 'income'),
    };
  };
  // Without a time the answer is about the last year, or what is to be paid in the coming month.
  const yearAgo = addDays(addMonths(today, -12), 1);
  let from = q.from ?? (q.to || all || first > yearAgo ? first : yearAgo), to = q.to ?? (open ? addMonths(today, 1) : q.from ? (q.from > today ? addMonths(q.from, 12) : today) : today);
  let when = q.when || (q.status === 'overdue' ? '' : q.status === 'open' ? 'kommande månaden' : from === first && !all ? '' : all ? 'sedan början' : 'senaste året'), got = pick(from, to);
  const size = (x: ReturnType<typeof pick>) => x.occs.length + x.incomes.length + x.buys.length + x.got.length;
  if (loose && !open && exact) { const more = pick(first, addMonths(today, 2)); if (size(more) > size(got)) { got = more; from = first; to = addMonths(today, 2); when = ''; } }
  let older = loose && !open && from > first && size(pick(first, addDays(from, -1))) > 0;
  if (older && !size(got)) { from = first; got = pick(first, to); when = 'sedan början'; older = false; }

  // What is to come is about what leaves the account, the rest is about what it cost me.
  // On its first day a month is not "to come": it is the month that is going on.
  const coming = open || from > today || q.when.startsWith('kommande');
  const cost = total(got.occs, (o) => (coming ? (o.status === 'paid' ? o.amount : o.left) : o.mine)) + total(got.buys, mineOf), income = total(got.incomes, (o) => o.mine) + total(got.got, (t) => t.amount);
  const main = cost || income, startDay = d.settings.periodDay;
  const sums = new Map<MonthKey, Ore>(), put = (date: ISO, v: Ore) => { const k = periodOf(date, startDay); sums.set(k, (sums.get(k) ?? 0) + v); };
  if (cost) { for (const o of got.occs) put(o.due, o.mine); for (const t of got.buys) put(t.date, mineOf(t)); } else { for (const o of got.incomes) put(o.due, o.mine); for (const t of got.got) put(t.date, t.amount); }
  // Counted from the first hit, so that a new bill is not averaged over months when it did not exist.
  const months: Found['months'] = [], hit = older ? periodOf(from, startDay) : [...sums.keys()].sort()[0], last = periodOf(to < today ? to : today, startDay);
  if (!coming && hit) for (let k = hit; k <= last; k = addMonthKey(k, 1)) months.push({ key: k, value: sums.get(k) ?? 0 });
  // Only whole months: the one still going on would pull the average down.
  const base = months.filter((m) => { const p = periodRange(m.key, startDay); return p.from >= from && p.to <= to && p.to < today; });
  const order = <T>(l: T[], date: (x: T) => ISO, size: (x: T) => Ore) => [...l].sort((a, b) => (q.big ? size(b) - size(a) : 0) || (coming ? date(a).localeCompare(date(b)) : date(b).localeCompare(date(a))));
  const only = named.length === 1 && named[0].kind === 'bill' && !named[0].paused && (!named[0].end || named[0].end > today) ? named[0] : null;

  // "Hyran" is called Hyra when everything found has that name.
  const found = new Set([...got.occs, ...got.incomes].map((o) => o.bill.name).concat([...got.buys, ...got.got].map((t) => t.text))), same = found.size === 1 ? [...found][0] : '';
  const about = q.groups.length || q.nums.length ? same || [...new Set(names)].join(q.groups.length > 1 ? ' och ' : ' ') || q.nums.map((n) => (n.ore === null ? n.digits : formatKr(n.ore))).join(' ')
    : q.status === 'overdue' ? 'försenat' : q.status === 'open' ? 'att betala' : q.kind === 'sub' ? 'abonnemang' : q.kind === 'bill' ? 'räkningar' : q.kind === 'buy' ? 'utgifter' : q.kind === 'income' ? 'inkomster' : 'allt';
  const limits = q.min !== null && exact && !q.nums.length ? `på ${formatKr(q.min)}` : exact || (q.min === null && q.max === null) ? '' : q.min !== null && q.max !== null ? `mellan ${formatNumber(q.min)} och ${formatKr(q.max)}` : q.min !== null ? (q.min % 100 === 1 ? `över ${formatKr(q.min - 1)}` : `från ${formatKr(q.min)}`) : (q.max! % 100 === 99 ? `under ${formatKr(q.max! + 1)}` : `upp till ${formatKr(q.max!)}`);
  return {
    ask: q, title: cap([about, names.length && q.status === 'open' ? 'att betala' : names.length && q.status === 'overdue' ? 'försenat' : '', limits, when].filter(Boolean).join(' ')),
    bills: loose && !open && q.min === null && q.max === null ? named.filter((b) => !q.kind || (q.kind === 'sub' ? b.subscription : q.kind === 'income' ? b.kind === 'income' : q.kind === 'bill' && b.kind === 'bill')) : [],
    occs: order(got.occs, (o) => o.due, (o) => o.mine), incomes: order(got.incomes, (o) => o.due, (o) => o.mine), buys: order(got.buys, (t) => t.date, mineOf), got: order(got.got, (t) => t.date, (t) => t.amount),
    cost, income, unpaid: coming ? 0 : total(got.occs.filter((o) => o.status !== 'paid'), (o) => o.left),
    perMonth: main && !exact && base.length > 1 ? Math.round(total(base, (m) => m.value) / base.length) : null, months: months.length > 2 && !exact ? months.slice(-12) : [],
    shared: !coming && (got.occs.some((o) => o.mine !== o.amount) || got.buys.some((t) => mineOf(t) !== t.amount)), base: q.groups.map((g) => g.map((w) => w.text).join(' ')).join(' och ') || (q.kind ? { sub: 'abonnemang', bill: 'räkningar', buy: 'utgifter', income: 'inkomster' }[q.kind] : ''),
    lastPaid: only && !coming ? got.occs.reduce<ISO | null>((l, o) => { const d = o.status === 'paid' ? o.rec?.paidOn ?? o.due : null; return d && (!l || d > l) ? d : l; }, null) : null,
    note, older, yearly: only && !q.when ? yearlyCost(only, today) || null : null,
  };
}


/** Questions worth trying, made from what is in the app, and only those that have an answer. */
export function examples(d: Data, recs: RecMap, today: ISO): string[] {
  const cost = new Map<string, Ore>(), shop = new Map<string, number>(), month = periodRange(addMonthKey(periodOf(today, d.settings.periodDay), -1), d.settings.periodDay);
  for (const t of d.txns) {
    if (t.deletedAt || t.kind !== 'expense') continue;
    if (t.date >= month.from && t.date <= month.to) cost.set(t.category, (cost.get(t.category) ?? 0) + mineOf(t));
    if (t.text && t.text.length < 18) shop.set(t.text, (shop.get(t.text) ?? 0) + 1);
  }
  const top = <K>(m: Map<K, number>) => [...m].sort((a, b) => b[1] - a[1])[0]?.[0], cat = top(cost), often = top(shop), bill = d.bills.filter((b) => !b.deletedAt && !b.paused && b.kind === 'bill').sort((a, b) => yearlyCost(b, today) - yearlyCost(a, today))[0];
  const list = ['obetalda', cat && `${categoryOf(cat, d.settings.categories).name.toLowerCase()} förra månaden`, often && `${often} i år`, bill && `vad kostar ${bill.name} per år`, 'över 1 000 kr', 'nästa vecka'];
  return list.filter((q): q is string => { const f = q ? find(q, d, recs, today) : null; return !!f && f.occs.length + f.buys.length > 0; });
}
