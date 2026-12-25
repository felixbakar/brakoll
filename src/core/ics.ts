import { addDays, parts, toNum, type ISO } from './dates.ts';
import { formatKr } from './money.ts';
import { currentTerm, occurrences, type Occ, type RecMap } from './bills.ts';
import type { Bill, Term } from './types.ts';

const esc = (s: string) => s.replace(/\\/g, '\\\\').replace(/\n/g, '\\n').replace(/([,;])/g, '\\$1');

/** Lines may be at most 75 bytes; longer ones continue after a leading space. */
function fold(line: string): string {
  const enc = new TextEncoder();
  if (enc.encode(line).length <= 75) return line;
  const out: string[] = [];
  let cur = '', size = 0;
  for (const ch of line) {
    const n = enc.encode(ch).length;
    if (size + n > (out.length ? 74 : 75)) { out.push(cur); cur = ''; size = 0; }
    cur += ch; size += n;
  }
  out.push(cur);
  return out.join('\r\n ');
}

const compact = (d: ISO) => d.replace(/-/g, '');

interface Entry { uid: string; day: ISO; title: string; info: string; alarm: string; rule?: string }

function file(list: Entry[], remindDays: number, stamp: number): string {
  const at = new Date(stamp).toISOString().replace(/[-:]/g, '').slice(0, 15) + 'Z';
  const lines = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Bra koll//SV', 'CALSCALE:GREGORIAN', 'METHOD:PUBLISH', 'X-WR-CALNAME:Räkningar'];
  for (const e of list) {
    lines.push('BEGIN:VEVENT', `UID:${e.uid}@brakoll`, `DTSTAMP:${at}`, `DTSTART;VALUE=DATE:${compact(e.day)}`, `DTEND;VALUE=DATE:${compact(addDays(e.day, 1))}`, ...(e.rule ? [`RRULE:${e.rule}`] : []),
      `SUMMARY:${esc(e.title)}`, `DESCRIPTION:${esc(e.info)}`, 'TRANSP:TRANSPARENT',
      'BEGIN:VALARM', 'ACTION:DISPLAY', `DESCRIPTION:${esc(e.alarm)}`,
      // All-day events start at midnight, so nine hours later is 09:00 the same day.
      `TRIGGER:${remindDays <= 0 ? 'PT9H' : `-P${remindDays - 1}DT15H`}`, 'END:VALARM', 'END:VEVENT');
  }
  lines.push('END:VCALENDAR');
  return lines.map(fold).join('\r\n') + '\r\n';
}

/** A calendar file with one all-day event per due date and a reminder at 09:00. */
export function toIcs(list: Occ[], remindDays: number, stamp: number): string {
  return file(list.map((o) => ({
    uid: o.id.replace(/\|/g, '-'), day: o.payBy, title: `Betala ${o.bill.name}: ${formatKr(o.left)}`, alarm: `${o.bill.name} ska betalas`,
    info: [`Förfaller ${o.due}`, o.bill.giro && `Giro: ${o.bill.giro}`, o.bill.ocr && `OCR: ${o.bill.ocr}`].filter(Boolean).join('\n'),
  })), remindDays, stamp);
}

/** The last free day of a trial, with a reminder the day before. */
export function trialIcs(b: Pick<Bill, 'id' | 'name'>, day: ISO, price: string, stamp: number): string {
  return file([{ uid: `${b.id}-prova`, day, title: `Sista dagen gratis: ${b.name}`, info: `Sedan kostar det ${price}. Säg upp i dag om du inte vill ha kvar det.`, alarm: `Säg upp ${b.name} om du inte vill ha kvar det` }], 1, stamp);
}

/** The rhythm of a bill in calendar language. The 31st becomes the last day in shorter months, like in the app. */
export function repeatRule(term: Term, end?: ISO | null): string | undefined {
  if (term.unit === 'once') return undefined;
  const every = Math.max(1, Math.floor(term.every)), until = end ? `;UNTIL=${compact(end)}` : '';
  if (term.unit === 'week') return `FREQ=WEEKLY;INTERVAL=${every}${until}`;
  const day = term.eom ? 31 : term.day ?? Number(term.start.slice(8));
  const by = day <= 28 ? `BYMONTHDAY=${day}` : `BYMONTHDAY=${Array.from({ length: day - 27 }, (_, i) => 28 + i).join(',')};BYSETPOS=-1`;
  return `FREQ=MONTHLY;INTERVAL=${every};${by}${until}`;
}

/** One event per bill that goes on by itself, so that the calendar only has to be filled once. */
export function toRepeatingIcs(list: { bill: Bill; term: Term; next: ISO }[], remindDays: number, stamp: number): string {
  return file(list.map(({ bill, term, next }) => ({
    uid: `${bill.id}-tills-vidare`, day: next, title: `Betala ${bill.name}`, alarm: `${bill.name} ska betalas`, rule: repeatRule(term, bill.end),
    info: ['Belopp och betalningsuppgifter finns i Bra koll.', bill.giro && `Giro: ${bill.giro}`].filter(Boolean).join('\n'),
  })), remindDays, stamp);
}

export interface Lasting { bill: Bill; term: Term; next: ISO; /** Rhythm and place in it, to see when the calendar is out of date. */ key: string }
export interface InCalendar { all: Lasting[]; fresh: Lasting[]; wrong: { id: string; name: string; why: string }[] }

/** What to put in the calendar, what is there already, and what there no longer agrees with the app. */
export function inCalendar(bills: Bill[], recs: RecMap, today: ISO, saved: Record<string, string>): InCalendar {
  const out: InCalendar = { all: [], fresh: [], wrong: [] };
  for (const bill of bills) {
    if (bill.kind !== 'bill') continue;
    const was = saved[bill.id], off = bill.deletedAt ? 'borttagen' : bill.paused ? 'pausad' : bill.autoMark ? 'bockas av automatiskt' : '';
    const next = off ? undefined : occurrences([bill], recs, today, addDays(today, 800), today).find((o) => o.status !== 'paid' && o.status !== 'skipped')?.nominal;
    if (!next) {
      // A single event passes by itself, and so does a series that was given its last day.
      if (was && !was.startsWith('once') && !was.includes('UNTIL')) out.wrong.push({ id: bill.id, name: bill.name, why: off || 'avslutad' });
      else if (was && off && !(was.startsWith('once') && was.slice(5) < today)) out.wrong.push({ id: bill.id, name: bill.name, why: off });
      continue;
    }
    const term = currentTerm(bill, next), rule = repeatRule(term, bill.end), every = Math.max(1, Math.floor(term.every)), [y, m] = parts(next);
    const row = { bill, term, next, key: rule ? `${rule}|${term.unit === 'week' ? toNum(next) % (7 * every) : (y * 12 + m) % every}` : `once|${next}` };
    out.all.push(row);
    if (was === undefined) out.fresh.push(row);
    else if (was !== row.key) out.wrong.push({ id: bill.id, name: bill.name, why: 'ändrad' });
  }
  return out;
}
