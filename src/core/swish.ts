/**
 * Links that open Swish with everything filled in. The format is Swish's own:
 * https://developer.swish.nu/documentation/guides/generate-qr-codes
 */
import type { Ore } from './money.ts';

/** A mobile number as 46701234567, or a company's 123 number. Null when it is neither. */
export function swishNumber(input: string): string | null {
  const d = input.replace(/^\s*\+/, '').replace(/[\s\-().]/g, '').replace(/^00/, '');
  if (/^07\d{8}$/.test(d)) return '46' + d.slice(1);
  if (/^460?7\d{8}$/.test(d)) return '46' + d.slice(d[2] === '0' ? 3 : 2);
  return /^123\d{7}$/.test(d) ? d : null;
}

export function formatSwish(number: string): string {
  const m = /^46(\d{2})(\d{3})(\d{2})(\d{2})$/.exec(number);
  return m ? `0${m[1]}-${m[2]} ${m[3]} ${m[4]}` : number.replace(/^(\d{3})(\d{3})(\d{2})(\d{2})$/, '$1 $2 $3 $4');
}

/** Amount and message can still be changed in Swish. The message is cut at the 50 characters Swish shows. */
export function swishLink(number: string, amount: Ore, message = ''): string {
  const msg = message.replace(/\s+/g, ' ').trim().slice(0, 50).trim();
  return `https://app.swish.nu/1/p/sw/?sw=${number}&amt=${(amount / 100).toFixed(2)}${msg ? `&msg=${encodeURIComponent(msg)}&edit=amt,msg` : '&edit=amt'}`;
}
