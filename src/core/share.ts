import { currentTerm, withLater } from './bills.ts';
import { isISO, type ISO } from './dates.ts';
import { readBill, readTerm } from './validate.ts';
import { fromBase64, toBase64 } from './backup.ts';
import type { Bill } from './types.ts';

/**
 * Bills travel between phones inside the link itself. The part after # is never sent to a
 * web server, so GitHub does not see it either.
 */
const MARK = '#/ta-emot/';

async function pipe(bytes: Uint8Array, through: CompressionStream | DecompressionStream): Promise<Uint8Array> {
  return new Uint8Array(await new Response(new Blob([bytes as BlobPart]).stream().pipeThrough(through as unknown as TransformStream<Uint8Array, Uint8Array>)).arrayBuffer());
}
const toUrl = (s: string) => s.replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const fromUrl = (s: string) => { const b = s.replace(/-/g, '+').replace(/_/g, '/'); return b + '='.repeat((4 - (b.length % 4)) % 4); };

/** `next` is the first unpaid due date of each bill, so no history is passed on. */
export async function packBills(list: { bill: Bill; next: ISO }[]): Promise<string> {
  const v = list.map(({ bill: b, next }) => {
    const t = currentTerm(b, next), later = b.terms[b.terms.indexOf(t) + 1];
    return { ...(later && { h: [later.start, later.amount] }), n: b.name, k: b.kind === 'income' ? 1 : 0, c: b.category.startsWith('egen-') ? 'ovrigt' : b.category, m: b.method, a: t.amount, u: t.unit, e: t.every, s: next, l: t.eom ? 1 : 0, d: t.day ?? null, x: b.end ?? null, g: b.giro, o: b.ocr, r: b.autoMark ? 1 : 0, v: b.variable ? 1 : 0, p: b.share, q: b.payer === 'other' ? 1 : 0, z: b.subscription ? 1 : 0, w: b.bindingUntil ?? null, y: b.noticeMonths ?? null };
  });
  return toUrl(toBase64(await pipe(new TextEncoder().encode(JSON.stringify({ v: 1, b: v })), new CompressionStream('deflate-raw'))));
}

export const shareLink = (base: string, code: string) => base.split('#')[0] + MARK + code;

/** Finds the code in a link, or in a whole message that contains one. */
export function findCode(text: string): string | null {
  const m = /#\/ta-emot\/([A-Za-z0-9_-]{20,})/.exec(text);
  return m ? m[1] : null;
}

export type Incoming = Omit<Bill, 'id' | 'createdAt' | 'updatedAt' | 'deletedAt'>;

export async function unpackBills(code: string): Promise<Incoming[] | null> {
  try {
    const bytes = await pipe(fromBase64(fromUrl(code)), new DecompressionStream('deflate-raw'));
    if (bytes.length > 500_000) return null;
    const raw = JSON.parse(new TextDecoder().decode(bytes)) as { v: number; b: Record<string, unknown>[] };
    if (raw?.v !== 1 || !Array.isArray(raw.b)) return null;
    const out: Incoming[] = [];
    for (const r of raw.b.slice(0, 200)) {
      const term = readTerm({ start: r.s, unit: r.u, every: r.e, eom: !!r.l, day: r.d, amount: r.a });
      const share = typeof r.p === 'number' ? r.p : 100;
      const bill = term && isISO(term.start) && readBill({
        id: 'x', kind: r.k ? 'income' : 'bill', name: String(r.n ?? '').slice(0, 120), category: r.c, method: r.m, terms: withLater([term], Array.isArray(r.h) && isISO(r.h[0]) && Number.isSafeInteger(r.h[1]) && (r.h[1] as number) > 0 ? { from: r.h[0], amount: r.h[1] as number } : null), end: r.x, giro: String(r.g ?? '').slice(0, 60), ocr: String(r.o ?? '').slice(0, 60),
        // What is my part is the other person's rest.
        autoMark: !!r.r && !(share < 100 && !r.q), variable: !!r.v, share: share < 100 ? 100 - share : 100, payer: share < 100 && !r.q ? 'other' : 'me', subscription: !!r.z, bindingUntil: r.w, noticeMonths: r.y,
      });
      if (bill) { const { id: _id, createdAt: _c, updatedAt: _u, deletedAt: _d, ...rest } = bill; out.push(rest); }
    }
    return out.length ? out : null;
  } catch { return null; }
}
