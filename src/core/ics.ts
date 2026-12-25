import { addDays, type ISO } from './dates.ts';
import { formatKr } from './money.ts';
import type { Occ } from './bills.ts';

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

/** A calendar file with one all-day event per due date and a reminder at 09:00. */
export function toIcs(list: Occ[], remindDays: number, stamp: number): string {
  const compact = (d: ISO) => d.replace(/-/g, '');
  const at = new Date(stamp).toISOString().replace(/[-:]/g, '').slice(0, 15) + 'Z';
  const lines = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Bra koll//SV', 'CALSCALE:GREGORIAN', 'METHOD:PUBLISH', 'X-WR-CALNAME:Räkningar'];
  for (const o of list) {
    const info = [`Förfaller ${o.due}`, o.bill.giro && `Giro: ${o.bill.giro}`, o.bill.ocr && `OCR: ${o.bill.ocr}`].filter(Boolean).join('\n');
    lines.push('BEGIN:VEVENT', `UID:${o.id.replace(/\|/g, '-')}@brakoll`, `DTSTAMP:${at}`, `DTSTART;VALUE=DATE:${compact(o.payBy)}`, `DTEND;VALUE=DATE:${compact(addDays(o.payBy, 1))}`,
      `SUMMARY:${esc(`Betala ${o.bill.name}: ${formatKr(o.amount)}`)}`, `DESCRIPTION:${esc(info)}`, 'TRANSP:TRANSPARENT',
      'BEGIN:VALARM', 'ACTION:DISPLAY', `DESCRIPTION:${esc(`${o.bill.name} ska betalas`)}`,
      // All-day events start at midnight, so nine hours later is 09:00 the same day.
      `TRIGGER:${remindDays <= 0 ? 'PT9H' : `-P${remindDays - 1}DT15H`}`, 'END:VALARM', 'END:VEVENT');
  }
  lines.push('END:VCALENDAR');
  return lines.map(fold).join('\r\n') + '\r\n';
}
