/** Draws a QR code. The reader in qr.ts holds the tables, and the tests let the two check each other. */
import { alignmentCentres, BLOCKS, ECC_PER_BLOCK, EXP, formatBits, functionModules, MASKS, mul } from './qr.ts';

const M = 1; // error correction level M: readable with 15 percent of it gone

/** The check bytes of one block. */
function ecc(data: number[], n: number): number[] {
  let gen = [1];
  for (let i = 0; i < n; i++) { const next = new Array<number>(gen.length + 1).fill(0); gen.forEach((g, j) => { next[j] ^= g; next[j + 1] ^= mul(g, EXP[i]); }); gen = next; }
  const rest = [...data, ...new Array<number>(n).fill(0)];
  for (let i = 0; i < data.length; i++) { const f = rest[i]; if (f) gen.forEach((g, j) => { rest[i + j] ^= mul(g, f); }); }
  return rest.slice(data.length);
}

/** Lines, blocks and lookalikes make a code hard to read. The mask with the least of them is used. */
function penalty(m: Uint8Array, dim: number): number {
  let sum = 0, dark = 0;
  const FINDER = [1, 0, 1, 1, 1, 0, 1];
  for (const at of [(a: number, b: number) => m[a * dim + b], (a: number, b: number) => m[b * dim + a]]) for (let a = 0; a < dim; a++) {
    let run = 1;
    for (let b = 1; b <= dim; b++) { if (b < dim && at(a, b) === at(a, b - 1)) run++; else { if (run >= 5) sum += run - 2; run = 1; } }
    for (let b = 0; b + 7 <= dim; b++) if (FINDER.every((v, i) => at(a, b + i) === v)) {
      const light = (from: number) => { for (let i = 0; i < 4; i++) { const p = from + i; if (p >= 0 && p < dim && at(a, p)) return false; } return true; };
      if (light(b - 4) || light(b + 7)) sum += 40;
    }
  }
  for (let y = 0; y < dim; y++) for (let x = 0; x < dim; x++) {
    dark += m[y * dim + x];
    if (x + 1 < dim && y + 1 < dim) { const v = m[y * dim + x]; if (v === m[y * dim + x + 1] && v === m[(y + 1) * dim + x] && v === m[(y + 1) * dim + x + 1]) sum += 3; }
  }
  return sum + Math.floor(Math.abs((dark * 20) / (dim * dim) - 10)) * 10;
}

/** The code as rows of 0 and 1 without a margin, or null when the text is too long. */
export function makeQr(text: string): { dim: number; cells: Uint8Array } | null {
  const bytes = new TextEncoder().encode(text);
  for (let ver = 1; ver <= 40; ver++) {
    const dim = ver * 4 + 17, fn = functionModules(ver), total = fn.reduce((a, v) => a + (v ? 0 : 1), 0) >> 3, blocks = BLOCKS[M][ver - 1], check = ECC_PER_BLOCK[M][ver - 1], room = total - blocks * check, width = ver < 10 ? 8 : 16;
    if (4 + width + bytes.length * 8 > room * 8) continue;

    const bits: number[] = [], put = (v: number, n: number) => { for (let i = n - 1; i >= 0; i--) bits.push((v >> i) & 1); };
    put(4, 4); put(bytes.length, width); bytes.forEach((b) => put(b, 8));
    put(0, Math.min(4, room * 8 - bits.length)); while (bits.length % 8) bits.push(0);
    const data: number[] = [];
    for (let i = 0; i < bits.length; i += 8) data.push(parseInt(bits.slice(i, i + 8).join(''), 2));
    for (let i = 0; data.length < room; i++) data.push(i % 2 ? 0x11 : 0xec);

    const short = blocks - (total % blocks), len = Math.floor(total / blocks) - check, parts: number[][] = [];
    for (let i = 0, at = 0; i < blocks; i++) { const n = i < short ? len : len + 1; parts.push(data.slice(at, at + n)); at += n; }
    const checks = parts.map((p) => ecc(p, check)), words: number[] = [];
    for (let i = 0; i <= len; i++) for (const p of parts) if (i < p.length) words.push(p[i]);
    for (let i = 0; i < check; i++) for (const c of checks) words.push(c[i]);

    const base = new Uint8Array(dim * dim), set = (x: number, y: number, v: number) => { if (x >= 0 && y >= 0 && x < dim && y < dim) base[y * dim + x] = v; };
    for (let i = 0; i < dim; i++) { set(6, i, i % 2 ? 0 : 1); set(i, 6, i % 2 ? 0 : 1); }
    for (const [cx, cy] of [[3, 3], [dim - 4, 3], [3, dim - 4]]) for (let y = -4; y <= 4; y++) for (let x = -4; x <= 4; x++) { const d = Math.max(Math.abs(x), Math.abs(y)); set(cx + x, cy + y, d === 2 || d === 4 ? 0 : 1); }
    const c = alignmentCentres(ver), last = c.length - 1;
    c.forEach((y, j) => c.forEach((x, i) => { if ((i === 0 && j === 0) || (i === last && j === 0) || (i === 0 && j === last)) return; for (let v = -2; v <= 2; v++) for (let u = -2; u <= 2; u++) set(x + u, y + v, Math.max(Math.abs(u), Math.abs(v)) === 1 ? 0 : 1); }));
    if (ver >= 7) { let r = ver; for (let i = 0; i < 12; i++) r = (r << 1) ^ ((r >> 11) * 0x1f25); const v = (ver << 12) | r; for (let i = 0; i < 18; i++) { const a = dim - 11 + (i % 3), b = Math.floor(i / 3), bit = (v >> i) & 1; set(a, b, bit); set(b, a, bit); } }

    let best: Uint8Array | null = null, low = Infinity;
    MASKS.forEach((mask, k) => {
      const m = base.slice(), f = formatBits(k), on = (x: number, y: number, i: number) => { m[y * dim + x] = (f >> i) & 1; }; // level M is written as 00
      for (let i = 0; i <= 5; i++) on(8, i, i);
      on(8, 7, 6); on(8, 8, 7); on(7, 8, 8);
      for (let i = 9; i < 15; i++) on(14 - i, 8, i);
      for (let i = 0; i < 8; i++) on(dim - 1 - i, 8, i);
      for (let i = 8; i < 15; i++) on(8, dim - 15 + i, i);
      m[(dim - 8) * dim + 8] = 1;
      let n = 0;
      for (let right = dim - 1, up = true; right >= 1; right -= 2, up = !up) {
        if (right === 6) right = 5;
        for (let v = 0; v < dim; v++) for (let j = 0; j < 2; j++) {
          const x = right - j, y = up ? dim - 1 - v : v;
          if (fn[y * dim + x]) continue;
          m[y * dim + x] = (((words[n >> 3] ?? 0) >> (7 - (n & 7))) & 1) ^ (mask(x, y) ? 1 : 0); n++;
        }
      }
      const p = penalty(m, dim);
      if (p < low) { low = p; best = m; }
    });
    return { dim, cells: best! };
  }
  return null;
}

/** One path for the dark squares, in units of one square. */
export function qrPath({ dim, cells }: { dim: number; cells: Uint8Array }): string {
  let d = '';
  for (let y = 0; y < dim; y++) for (let x = 0; x < dim;) { let w = 0; while (x + w < dim && cells[y * dim + x + w]) w++; if (w) d += `M${x} ${y}h${w}v1h-${w}z`; x += w || 1; }
  return d;
}
