import { addMonths, formatDate, type ISO } from './dates.ts';
import type { Bill } from './types.ts';

/** The first day a subscription can end when the notice is given today, or null when nothing is known. */
export function lastDay(b: Pick<Bill, 'bindingUntil' | 'noticeMonths'>, today: ISO): ISO | null {
  const notice = b.noticeMonths ? addMonths(today, b.noticeMonths) : null, bound = b.bindingUntil && b.bindingUntil > today ? b.bindingUntil : null;
  return notice && bound ? (notice > bound ? notice : bound) : notice ?? bound;
}

/** A polite and complete notice of termination, ready to send. */
export function cancelText(b: Pick<Bill, 'name' | 'bindingUntil' | 'noticeMonths'>, today: ISO, who: string, customer: string): string {
  const end = lastDay(b, today);
  return [
    'Hej,', '',
    `Jag vill säga upp mitt abonnemang hos ${b.name}${end ? ` från och med ${formatDate(end, today)}, eller tidigare om det går` : ' så snart som möjligt'}.`, '',
    'Bekräfta gärna uppsägningen skriftligt och skriv vilken dag som blir den sista. Jag vill inte ha något nytt erbjudande.', '',
    ...(customer.trim() ? [`Kundnummer: ${customer.trim()}`] : []),
    'Med vänlig hälsning', who.trim(),
  ].join('\n').trim();
}
