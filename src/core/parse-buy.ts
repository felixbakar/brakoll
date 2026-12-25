/** Turns "willys 245, kaffe 45 i går" into purchases. Made for typing fast and for dictation. */
import { guessCategory, INCOME_IDS } from './categories.ts';
import { addDays, isISO, make, weekday, type ISO } from './dates.ts';
import { parseAmount, type Ore } from './money.ts';

export interface Buy { text: string; amount: Ore; date: ISO; category: string }

const DAYS = ['måndag', 'tisdag', 'onsdag', 'torsdag', 'fredag', 'lördag', 'söndag'];
const MONTHS = ['jan', 'feb', 'mar', 'apr', 'maj', 'jun', 'jul', 'aug', 'sep', 'okt', 'nov', 'dec'];
const AMOUNT = /(?:^|\s)(\d{1,3}(?: \d{3})+(?:[,.:]\d{1,2})?|\d+(?:[,.:]\d{1,2})?)(?=\s|$|:-|kr)(?:\s*(?:kronor|kr|spänn|sek|:-)(?=\s|$))?/i;

/** Takes the words about time out of the text. Without any, it was today. */
function takeDate(s: string, today: ISO): { rest: string; date: ISO } {
  const cut = (m: RegExpExecArray) => (s.slice(0, m.index) + ' ' + s.slice(m.index + m[0].length)).trim();
  let m = /(^|\s)i ?förrgår(?=\s|$)/i.exec(s);
  if (m) return { rest: cut(m), date: addDays(today, -2) };
  m = /(^|\s)i ?går(?=\s|$)/i.exec(s);
  if (m) return { rest: cut(m), date: addDays(today, -1) };
  m = /(^|\s)i ?dag(?=\s|$)/i.exec(s);
  if (m) return { rest: cut(m), date: today };
  m = /(?:^|\s)(?:i |på )?(måndag|tisdag|onsdag|torsdag|fredag|lördag|söndag)s?(?=\s|$)/i.exec(s);
  if (m) { const back = (weekday(today) - 1 - DAYS.indexOf(m[1].toLowerCase()) + 7) % 7; return { rest: cut(m), date: addDays(today, -(back || 7)) }; }
  const near = (month: number, day: number): ISO | null => { const y = Number(today.slice(0, 4)), iso = make(y, month, day); const at = iso > today ? make(y - 1, month, day) : iso; return isISO(at) ? at : null; };
  m = /(?:^|\s)(?:den )?(\d{1,2})[/.](\d{1,2})(?=\s|$)/.exec(s);
  // "24/12" is a date, "24.50" is an amount.
  if (m && (m[0].includes('/') || Number(m[2]) <= 12 && m[2].length < 2)) { const d = near(Number(m[2]), Number(m[1])); if (d) return { rest: cut(m), date: d }; }
  m = /(?:^|\s)(?:den )?(\d{1,2}) (jan|feb|mar|apr|maj|jun|jul|aug|sep|okt|nov|dec)[a-zåäö]*\.?(?=\s|$)/i.exec(s);
  if (m) { const d = near(MONTHS.indexOf(m[2].toLowerCase()) + 1, Number(m[1])); if (d) return { rest: cut(m), date: d }; }
  return { rest: s, date: today };
}

export function parseBuys(input: string, today: ISO, rules: { match: string; category: string }[] = []): Buy[] {
  // A comma splits purchases unless it is a decimal comma. "och" splits when there is an amount on both sides.
  const parts = input.replace(/\u00a0/g, ' ').split(/[\n;+]|,(?!\d{1,2}(?:\D|$))/).flatMap((p) => {
    const bits = p.split(/\s+och\s+/i), out: string[] = [];
    for (const b of bits) if (out.length && !(AMOUNT.test(out[out.length - 1]) && AMOUNT.test(b))) out[out.length - 1] += ' och ' + b; else out.push(b);
    return out;
  });
  const buys: Buy[] = [];
  let date = today;
  for (const p of parts) {
    const got = takeDate(p.trim(), today), m = AMOUNT.exec(got.rest);
    if (!m) continue;
    const amount = parseAmount(m[1]);
    if (!amount) continue;
    // The day in front counts for the rest of the line too. After the amount it is about that purchase only.
    const lead = got.rest !== p.trim() && AMOUNT.exec(p.trim())!.index >= m.index + (p.trim().length - got.rest.length) - 1;
    if (lead) date = got.date;
    const text = (got.rest.slice(0, m.index) + ' ' + got.rest.slice(m.index + m[0].length)).replace(/(^|\s)(för|på|hos|köpte|handlade|kr|kronor)(?=\s|$)/gi, ' ').replace(/\s+/g, ' ').replace(/^[\s.,:-]+|[\s.,:-]+$/g, '');
    const guess = guessCategory(text, rules)?.category;
    buys.push({ text: text.replace(/^./, (c) => c.toUpperCase()), amount, date: got.rest !== p.trim() ? got.date : date, category: guess && !INCOME_IDS.has(guess) ? guess : 'ovrigt' });
  }
  return buys;
}
