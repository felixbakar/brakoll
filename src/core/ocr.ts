/** Check digits used on Swedish invoices (Luhn, "mod 10"). */
export function luhnValid(digits: string): boolean {
  if (!/^\d{2,}$/.test(digits)) return false;
  let sum = 0;
  for (let i = digits.length - 1, dbl = false; i >= 0; i--, dbl = !dbl) {
    let n = Number(digits[i]);
    if (dbl) { n *= 2; if (n > 9) n -= 9; }
    sum += n;
  }
  return sum % 10 === 0;
}

export type GiroKind = 'bankgiro' | 'plusgiro' | 'other';

export interface Giro { kind: GiroKind; formatted: string; valid: boolean }

/** Tells bankgiro (3-4 digits, dash, 4 digits) from plusgiro (dash before the last digit). */
export function readGiro(input: string): Giro | null {
  const s = input.trim().replace(/^(bg|bankgiro|pg|plusgiro)\.?:?\s*/i, '');
  if (!s) return null;
  const hint = /^(bg|bankgiro)/i.test(input.trim()) ? 'bankgiro' : /^(pg|plusgiro)/i.test(input.trim()) ? 'plusgiro' : null;
  const digits = s.replace(/[\s-]/g, '');
  if (!/^\d{2,}$/.test(digits)) return { kind: 'other', formatted: s, valid: false };
  const looksBg = /^\d{3,4}-\d{4}$/.test(s.replace(/\s/g, ''));
  const looksPg = /^[\d\s]{1,9}-\s?\d$/.test(s);
  if ((looksBg || hint === 'bankgiro' || (!looksPg && !hint && (digits.length === 7 || digits.length === 8))) && digits.length >= 7 && digits.length <= 8) {
    return { kind: 'bankgiro', formatted: `${digits.slice(0, -4)}-${digits.slice(-4)}`, valid: luhnValid(digits) };
  }
  if ((looksPg || hint === 'plusgiro') && digits.length <= 8) {
    const body = digits.slice(0, -1).replace(/\B(?=(\d{2})+(?!\d))/g, ' ');
    return { kind: 'plusgiro', formatted: `${body}-${digits.slice(-1)}`, valid: luhnValid(digits) };
  }
  return { kind: 'other', formatted: s, valid: false };
}

export type OcrCheck = 'empty' | 'ok' | 'suspicious' | 'text';

export function checkOcr(input: string): OcrCheck {
  const s = input.replace(/\s/g, '');
  if (!s) return 'empty';
  if (!/^\d+$/.test(s)) return 'text';
  return luhnValid(s) ? 'ok' : 'suspicious';
}
