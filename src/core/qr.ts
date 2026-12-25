/**
 * QR code reader. Safari has no built-in one, and a library would be larger than the rest of
 * the import code together. Handles rotation, perspective, uneven light and damaged codes.
 */
export interface Gray { data: Uint8Array | Uint8ClampedArray; width: number; height: number }
interface Pt { x: number; y: number }

// ── Black and white ───────────────────────────────────────────────────────────

export function toGray(rgba: Uint8ClampedArray, width: number, height: number): Gray {
  const data = new Uint8Array(width * height);
  for (let i = 0, p = 0; i < data.length; i++, p += 4) data[i] = (rgba[p] * 77 + rgba[p + 1] * 150 + rgba[p + 2] * 29) >> 8;
  return { data, width, height };
}

class Bits {
  data: Uint8Array; width: number; height: number;
  constructor(width: number, height: number) { this.width = width; this.height = height; this.data = new Uint8Array(width * height); }
  dark(x: number, y: number): boolean { x |= 0; y |= 0; return x >= 0 && y >= 0 && x < this.width && y < this.height && this.data[y * this.width + x] === 1; }
}

/** Compares each pixel with the mean of its surroundings, so a shadow over the paper is fine. */
function binarize(g: Gray, radius: number, bias: number): Bits {
  const { width: w, height: h, data } = g;
  const sums = new Float64Array((w + 1) * (h + 1));
  for (let y = 0; y < h; y++) for (let x = 0, row = 0; x < w; x++) { row += data[y * w + x]; sums[(y + 1) * (w + 1) + x + 1] = sums[y * (w + 1) + x + 1] + row; }
  const out = new Bits(w, h);
  for (let y = 0; y < h; y++) {
    const y0 = Math.max(0, y - radius), y1 = Math.min(h, y + radius + 1);
    for (let x = 0; x < w; x++) {
      const x0 = Math.max(0, x - radius), x1 = Math.min(w, x + radius + 1);
      const s = sums[y1 * (w + 1) + x1] - sums[y0 * (w + 1) + x1] - sums[y1 * (w + 1) + x0] + sums[y0 * (w + 1) + x0];
      out.data[y * w + x] = data[y * w + x] * (x1 - x0) * (y1 - y0) < s * bias ? 1 : 0;
    }
  }
  return out;
}

// ── Finding the three corner squares ──────────────────────────────────────────

function finderRatio(c: number[]): boolean {
  const total = c[0] + c[1] + c[2] + c[3] + c[4];
  if (total < 7) return false;
  const m = total / 7, tol = m * 0.6;
  return Math.abs(c[0] - m) < tol && Math.abs(c[1] - m) < tol && Math.abs(c[2] - 3 * m) < 3 * tol && Math.abs(c[3] - m) < tol && Math.abs(c[4] - m) < tol;
}

/** Runs through a suspected centre along one axis and returns the true centre, or null. */
function cross(b: Bits, x: number, y: number, dx: number, dy: number, max: number): { at: number; size: number } | null {
  const c = [0, 0, 0, 0, 0];
  let i = 0;
  while (b.dark(x - i * dx, y - i * dy) && c[2] < max) { c[2]++; i++; }
  while (!b.dark(x - i * dx, y - i * dy) && c[1] < max) { c[1]++; i++; }
  while (b.dark(x - i * dx, y - i * dy) && c[0] < max) { c[0]++; i++; }
  let j = 1;
  while (b.dark(x + j * dx, y + j * dy) && c[2] < 2 * max) { c[2]++; j++; }
  while (!b.dark(x + j * dx, y + j * dy) && c[3] < max) { c[3]++; j++; }
  while (b.dark(x + j * dx, y + j * dy) && c[4] < max) { c[4]++; j++; }
  if (!finderRatio(c)) return null;
  return { at: j - c[4] - c[3] - c[2] / 2, size: c[0] + c[1] + c[2] + c[3] + c[4] };
}

interface Finder extends Pt { size: number; hits: number }

function findFinders(b: Bits): Finder[] {
  const out: Finder[] = [];
  const max = Math.max(b.width, b.height);
  for (let y = 0; y < b.height; y++) {
    const c = [0, 0, 0, 0, 0];
    let state = 0;
    for (let x = 0; x <= b.width; x++) {
      const dark = x < b.width && b.dark(x, y);
      if (dark === (state % 2 === 0)) { c[state]++; continue; }
      if (state === 0 && c[0] === 0) continue;
      if (state < 4) { c[++state] = 1; continue; }
      if (finderRatio(c)) {
        const cx = x - c[4] - c[3] - c[2] / 2;
        const v = cross(b, Math.floor(cx), y, 0, 1, max);
        if (v) {
          const cy = y + v.at, h = cross(b, Math.floor(cx), Math.floor(cy), 1, 0, max);
          if (h) {
            const px = Math.floor(cx) + h.at, size = (h.size + v.size) / 2;
            const near = out.find((f) => Math.hypot(f.x - px, f.y - cy) < size / 3 && Math.abs(f.size - size) < size / 2);
            if (near) { const n = near.hits; near.x = (near.x * n + px) / (n + 1); near.y = (near.y * n + cy) / (n + 1); near.size = (near.size * n + size) / (n + 1); near.hits++; }
            else out.push({ x: px, y: cy, size, hits: 1 });
          }
        }
      }
      c[0] = c[2]; c[1] = c[3]; c[2] = c[4]; c[3] = 1; c[4] = 0; state = 3;
    }
  }
  return out.filter((f) => f.hits > 1 || f.size < 12).sort((p, q) => q.hits - p.hits).slice(0, 12);
}

/** Groups of three that form a right angle with equal legs, best first. */
function triples(f: Finder[]): [Finder, Finder, Finder][] {
  const out: { t: [Finder, Finder, Finder]; score: number }[] = [];
  for (let i = 0; i < f.length; i++) for (let j = 0; j < f.length; j++) for (let k = j + 1; k < f.length; k++) {
    if (i === j || i === k) continue;
    const a = f[i], p = f[j], q = f[k];
    const u = { x: p.x - a.x, y: p.y - a.y }, v = { x: q.x - a.x, y: q.y - a.y };
    const lu = Math.hypot(u.x, u.y), lv = Math.hypot(v.x, v.y);
    if (lu < a.size || lv < a.size) continue;
    const cos = Math.abs((u.x * v.x + u.y * v.y) / (lu * lv)), ratio = Math.abs(Math.log(lu / lv));
    const sizes = Math.max(a.size, p.size, q.size) / Math.min(a.size, p.size, q.size);
    if (cos > 0.45 || ratio > 0.5 || sizes > 2) continue;
    // Image y grows downwards: top right must be clockwise before bottom left.
    const right = u.x * v.y - u.y * v.x > 0;
    out.push({ t: right ? [a, p, q] : [a, q, p], score: cos * 2 + ratio + (sizes - 1) });
  }
  return out.sort((x, y) => x.score - y.score).slice(0, 6).map((x) => x.t);
}

// ── Reading the grid ──────────────────────────────────────────────────────────

/** Distance from a finder centre to its outer edge in one direction: 3.5 modules. */
function edge(b: Bits, from: Pt, dx: number, dy: number, limit: number): number | null {
  let changes = 0, dark = true;
  for (let d = 0; d < limit; d += 0.5) {
    const now = b.dark(from.x + dx * d, from.y + dy * d);
    if (now !== dark) { dark = now; if (++changes === 3) return d; }
  }
  return null;
}

function moduleSize(b: Bits, p: Pt, q: Pt, guess: number): number {
  const len = Math.hypot(q.x - p.x, q.y - p.y), dx = (q.x - p.x) / len, dy = (q.y - p.y) / len;
  const all = [edge(b, p, dx, dy, guess * 6), edge(b, p, -dx, -dy, guess * 6), edge(b, q, dx, dy, guess * 6), edge(b, q, -dx, -dy, guess * 6)].filter((v): v is number => v !== null);
  return all.length ? all.reduce((s, v) => s + v, 0) / all.length / 3.5 : guess;
}

type Map2 = (u: number, v: number) => Pt;

/** Projective map from module coordinates to pixels, fixed by four point pairs. */
function perspective(src: Pt[], dst: Pt[]): Map2 {
  const a: number[][] = [];
  for (let i = 0; i < 4; i++) {
    const { x: u, y: v } = src[i], { x, y } = dst[i];
    a.push([u, v, 1, 0, 0, 0, -u * x, -v * x, x], [0, 0, 0, u, v, 1, -u * y, -v * y, y]);
  }
  for (let c = 0; c < 8; c++) {
    let p = c;
    for (let r = c + 1; r < 8; r++) if (Math.abs(a[r][c]) > Math.abs(a[p][c])) p = r;
    [a[c], a[p]] = [a[p], a[c]];
    const d = a[c][c] || 1e-9;
    for (let k = c; k < 9; k++) a[c][k] /= d;
    for (let r = 0; r < 8; r++) if (r !== c) { const f = a[r][c]; if (f) for (let k = c; k < 9; k++) a[r][k] -= f * a[c][k]; }
  }
  const h = a.map((r) => r[8]);
  return (u, v) => { const w = h[6] * u + h[7] * v + 1; return { x: (h[0] * u + h[1] * v + h[2]) / w, y: (h[3] * u + h[4] * v + h[5]) / w }; };
}

const ALIGN = [1, 1, 1, 1, 1, 1, 0, 0, 0, 1, 1, 0, 1, 0, 1, 1, 0, 0, 0, 1, 1, 1, 1, 1, 1];

/** The small square near the fourth corner tells how much the paper leans. */
function findAlignment(b: Bits, map: Map2, at: number, reach: number): Pt | null {
  let best = 0, bu = at, bv = at, n = 0;
  for (let du = -reach; du <= reach; du += 0.5) for (let dv = -reach; dv <= reach; dv += 0.5) {
    let s = 0;
    for (let i = 0; i < 25; i++) { const p = map(at + du + (i % 5) - 2, at + dv + Math.floor(i / 5) - 2); if (b.dark(p.x, p.y) === (ALIGN[i] === 1)) s++; }
    if (s > best) { best = s; bu = at + du; bv = at + dv; n = 1; }
    else if (s === best) { bu = (bu * n + at + du) / (n + 1); bv = (bv * n + at + dv) / (n + 1); n++; }
  }
  return best >= 22 ? map(bu, bv) : null;
}

function sample(b: Bits, map: Map2, dim: number): Uint8Array {
  const out = new Uint8Array(dim * dim);
  for (let y = 0; y < dim; y++) for (let x = 0; x < dim; x++) {
    let n = 0;
    for (const [ox, oy] of [[0.5, 0.5], [0.3, 0.5], [0.7, 0.5], [0.5, 0.3], [0.5, 0.7]]) { const p = map(x + ox, y + oy); if (b.dark(p.x, p.y)) n++; }
    out[y * dim + x] = n >= 3 ? 1 : 0;
  }
  return out;
}

function timing(m: Uint8Array, dim: number): number {
  let ok = 0;
  for (let i = 8; i < dim - 8; i++) { if (m[6 * dim + i] === (i % 2 ? 0 : 1)) ok++; if (m[i * dim + 6] === (i % 2 ? 0 : 1)) ok++; }
  return ok / Math.max(1, 2 * (dim - 16));
}

// ── Error correction ──────────────────────────────────────────────────────────

export const EXP = new Uint8Array(512), LOG = new Uint8Array(256);
for (let i = 0, x = 1; i < 255; i++) { EXP[i] = EXP[i + 255] = x; LOG[x] = i; x <<= 1; if (x & 256) x ^= 0x11d; }
export const mul = (a: number, b: number) => (a && b ? EXP[LOG[a] + LOG[b]] : 0);
const inv = (a: number) => EXP[255 - LOG[a]];

/** Reed-Solomon, corrected in place. False when there is too much damage. */
export function correct(msg: Uint8Array, ecc: number): boolean {
  const n = msg.length, synd = new Uint8Array(ecc);
  let bad = false;
  for (let i = 0; i < ecc; i++) { let s = 0; for (let j = 0; j < n; j++) s = mul(s, EXP[i]) ^ msg[j]; synd[i] = s; if (s) bad = true; }
  if (!bad) return true;
  // Berlekamp–Massey: the shortest polynomial that explains the syndromes.
  let loc = [1], old = [1], len = 0, m = 1, b = 1;
  for (let i = 0; i < ecc; i++) {
    let d = synd[i];
    for (let j = 1; j <= len; j++) d ^= mul(loc[j] ?? 0, synd[i - j]);
    if (!d) { m++; continue; }
    const t = loc.slice(), k = mul(d, inv(b));
    for (let j = 0; j < old.length; j++) loc[j + m] = (loc[j + m] ?? 0) ^ mul(k, old[j]);
    for (let j = 0; j < loc.length; j++) loc[j] ??= 0;
    if (2 * len <= i) { len = i + 1 - len; old = t; b = d; m = 1; } else m++;
  }
  if (2 * len > ecc) return false;
  const pos: number[] = [];
  for (let i = 0; i < n; i++) { let s = 0; for (let j = 0; j <= len; j++) s ^= mul(loc[j] ?? 0, EXP[(255 * 8 - i * j) % 255]); if (!s) pos.push(i); }
  if (pos.length !== len) return false;
  const omega = new Uint8Array(ecc);
  for (let i = 0; i < ecc; i++) for (let j = 0; j <= Math.min(i, len); j++) omega[i] ^= mul(synd[i - j], loc[j] ?? 0);
  for (const p of pos) {
    const xi = (255 - p) % 255;
    let num = 0, den = 0;
    for (let i = 0; i < ecc; i++) num ^= mul(omega[i], EXP[(xi * i) % 255]);
    for (let j = 1; j <= len; j += 2) den ^= mul(loc[j] ?? 0, EXP[(xi * (j - 1)) % 255]);
    if (!den) return false;
    msg[n - 1 - p] ^= mul(mul(num, inv(den)), EXP[p % 255]);
  }
  for (let i = 0; i < ecc; i++) { let s = 0; for (let j = 0; j < n; j++) s = mul(s, EXP[i]) ^ msg[j]; if (s) return false; }
  return true;
}

// Per version 1-40, for the levels L, M, Q, H.
export const ECC_PER_BLOCK = [
  [7, 10, 15, 20, 26, 18, 20, 24, 30, 18, 20, 24, 26, 30, 22, 24, 28, 30, 28, 28, 28, 28, 30, 30, 26, 28, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30],
  [10, 16, 26, 18, 24, 16, 18, 22, 22, 26, 30, 22, 22, 24, 24, 28, 28, 26, 26, 26, 26, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28],
  [13, 22, 18, 26, 18, 24, 18, 22, 20, 24, 28, 26, 24, 20, 30, 24, 28, 28, 26, 30, 28, 30, 30, 30, 30, 28, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30],
  [17, 28, 22, 16, 22, 28, 26, 26, 24, 28, 24, 28, 22, 24, 24, 30, 28, 28, 26, 28, 30, 24, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30]];
export const BLOCKS = [
  [1, 1, 1, 1, 1, 2, 2, 2, 2, 4, 4, 4, 4, 4, 6, 6, 6, 6, 7, 8, 8, 9, 9, 10, 12, 12, 12, 13, 14, 15, 16, 17, 18, 19, 19, 20, 21, 22, 24, 25],
  [1, 1, 1, 2, 2, 4, 4, 4, 5, 5, 5, 8, 9, 9, 10, 10, 11, 13, 14, 16, 17, 17, 18, 20, 21, 23, 25, 26, 28, 29, 31, 33, 35, 37, 38, 40, 43, 45, 47, 49],
  [1, 1, 2, 2, 4, 4, 6, 6, 8, 8, 8, 10, 12, 16, 12, 17, 16, 18, 21, 20, 23, 23, 25, 27, 29, 34, 34, 35, 38, 40, 43, 45, 48, 51, 53, 56, 59, 62, 65, 68],
  [1, 1, 2, 4, 4, 4, 5, 6, 8, 8, 11, 11, 16, 16, 18, 16, 19, 21, 25, 25, 25, 34, 30, 32, 35, 37, 40, 42, 45, 48, 51, 54, 57, 60, 63, 66, 70, 74, 77, 81]];
const LEVEL = [1, 0, 3, 2]; // the two format bits → index above

export const MASKS: ((x: number, y: number) => boolean)[] = [
  (x, y) => (x + y) % 2 === 0, (_, y) => y % 2 === 0, (x) => x % 3 === 0, (x, y) => (x + y) % 3 === 0,
  (x, y) => (Math.floor(x / 3) + Math.floor(y / 2)) % 2 === 0, (x, y) => ((x * y) % 2) + ((x * y) % 3) === 0, (x, y) => (((x * y) % 2) + ((x * y) % 3)) % 2 === 0, (x, y) => (((x + y) % 2) + ((x * y) % 3)) % 2 === 0];

export function formatBits(data: number): number {
  let r = data;
  for (let i = 0; i < 10; i++) r = (r << 1) ^ ((r >> 9) * 0x537);
  return ((data << 10) | r) ^ 0x5412;
}
const popcount = (n: number) => { let c = 0; for (; n; n &= n - 1) c++; return c; };

function readFormat(m: Uint8Array, dim: number): number | null {
  const at = (x: number, y: number) => m[y * dim + x];
  let a = 0, b = 0;
  for (let i = 0; i <= 5; i++) a |= at(8, i) << i;
  a |= (at(8, 7) << 6) | (at(8, 8) << 7) | (at(7, 8) << 8);
  for (let i = 9; i < 15; i++) a |= at(14 - i, 8) << i;
  for (let i = 0; i < 8; i++) b |= at(dim - 1 - i, 8) << i;
  for (let i = 8; i < 15; i++) b |= at(8, dim - 15 + i) << i;
  let best = 4, found: number | null = null;
  for (let d = 0; d < 32; d++) { const f = formatBits(d), e = Math.min(popcount(f ^ a), popcount(f ^ b)); if (e < best) { best = e; found = d; } }
  return found;
}

export function alignmentCentres(ver: number): number[] {
  if (ver === 1) return [];
  const n = Math.floor(ver / 7) + 2, step = ver === 32 ? 26 : Math.ceil((ver * 4 + 4) / (n * 2 - 2)) * 2, out = [6];
  for (let pos = ver * 4 + 10; out.length < n; pos -= step) out.splice(1, 0, pos);
  return out;
}

export function functionModules(ver: number): Uint8Array {
  const dim = ver * 4 + 17, f = new Uint8Array(dim * dim);
  const box = (x: number, y: number, w: number, h: number) => { for (let j = Math.max(0, y); j < Math.min(dim, y + h); j++) for (let i = Math.max(0, x); i < Math.min(dim, x + w); i++) f[j * dim + i] = 1; };
  box(0, 0, 9, 9); box(dim - 8, 0, 8, 9); box(0, dim - 8, 9, 8); box(6, 0, 1, dim); box(0, 6, dim, 1);
  const c = alignmentCentres(ver), last = c.length - 1;
  c.forEach((y, j) => c.forEach((x, i) => { if (!((i === 0 && j === 0) || (i === last && j === 0) || (i === 0 && j === last))) box(x - 2, y - 2, 5, 5); }));
  if (ver >= 7) { box(dim - 11, 0, 3, 6); box(0, dim - 11, 6, 3); }
  return f;
}

export function decodeMatrix(m: Uint8Array, dim: number): string | null {
  const ver = (dim - 17) / 4;
  if (!Number.isInteger(ver) || ver < 1 || ver > 40) return null;
  const format = readFormat(m, dim);
  if (format === null) return null;
  const level = LEVEL[format >> 3], mask = MASKS[format & 7], fn = functionModules(ver);
  const codewords: number[] = [];
  let bits = 0, n = 0;
  for (let right = dim - 1, up = true; right >= 1; right -= 2, up = !up) {
    if (right === 6) right = 5;
    for (let v = 0; v < dim; v++) for (let j = 0; j < 2; j++) {
      const x = right - j, y = up ? dim - 1 - v : v;
      if (fn[y * dim + x]) continue;
      bits = (bits << 1) | (m[y * dim + x] ^ (mask(x, y) ? 1 : 0));
      if (++n === 8) { codewords.push(bits); bits = 0; n = 0; }
    }
  }
  const blocks = BLOCKS[level][ver - 1], ecc = ECC_PER_BLOCK[level][ver - 1], total = codewords.length;
  const shortCount = blocks - (total % blocks), shortLen = Math.floor(total / blocks);
  const parts = Array.from({ length: blocks }, (_, i) => new Uint8Array(i < shortCount ? shortLen : shortLen + 1));
  let k = 0;
  const dataLen = shortLen - ecc;
  for (let i = 0; i < dataLen + 1; i++) parts.forEach((p, b) => { if (i < dataLen || b >= shortCount) p[i] = codewords[k++]; });
  for (let i = 0; i < ecc; i++) parts.forEach((p) => { p[p.length - ecc + i] = codewords[k++]; });
  const data: number[] = [];
  for (const p of parts) { if (!correct(p, ecc)) return null; for (let i = 0; i < p.length - ecc; i++) data.push(p[i]); }
  return readSegments(data, ver);
}

function readSegments(data: number[], ver: number): string | null {
  let at = 0;
  const left = () => data.length * 8 - at;
  const take = (n: number) => { let v = 0; for (let i = 0; i < n; i++, at++) v = v * 2 + ((data[at >> 3] >> (7 - (at & 7))) & 1); return v; };
  const size = ver < 10 ? 0 : ver < 27 ? 1 : 2;
  const ALNUM = '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ $%*+-./:';
  let text = '', charset = '';
  while (left() >= 4) {
    const mode = take(4);
    if (mode === 0) break;
    if (mode === 7) { const f = take(8), eci = f < 128 ? f : f < 192 ? ((f & 63) << 8) | take(8) : ((f & 31) << 16) | take(16); charset = eci === 26 ? 'utf-8' : eci === 3 || eci === 1 ? 'windows-1252' : ''; continue; }
    const width = mode === 1 ? [10, 12, 14][size] : mode === 2 ? [9, 11, 13][size] : mode === 4 ? [8, 16, 16][size] : 0;
    if (!width || left() < width) return text || null;
    let count = take(width);
    if (mode === 1) for (; count > 0; count -= 3) { const d = Math.min(3, count), w = [0, 4, 7, 10][d]; if (left() < w) return null; text += String(take(w)).padStart(d, '0'); }
    else if (mode === 2) for (; count > 0; count -= 2) { if (left() < (count > 1 ? 11 : 6)) return null; if (count > 1) { const v = take(11); text += ALNUM[Math.floor(v / 45)] + ALNUM[v % 45]; } else text += ALNUM[take(6)]; }
    else {
      if (left() < count * 8) return null;
      const bytes = Uint8Array.from({ length: count }, () => take(8));
      if (charset) text += new TextDecoder(charset).decode(bytes);
      else { try { text += new TextDecoder('utf-8', { fatal: true }).decode(bytes); } catch { text += new TextDecoder('windows-1252').decode(bytes); } }
    }
  }
  return text;
}

// ── All together ──────────────────────────────────────────────────────────────

function tryTriple(b: Bits, [tl, tr, bl]: [Finder, Finder, Finder]): string | null {
  const ms = (moduleSize(b, tl, tr, tl.size / 7) + moduleSize(b, tl, bl, tl.size / 7)) / 2;
  if (ms < 0.9) return null;
  const est = (Math.hypot(tr.x - tl.x, tr.y - tl.y) + Math.hypot(bl.x - tl.x, bl.y - tl.y)) / 2 / ms + 7;
  const base = Math.round((est - 17) / 4);
  const versions = [base, base - 1, base + 1, base - 2, base + 2].filter((v) => v >= 1 && v <= 40);
  const br = { x: tr.x + bl.x - tl.x, y: tr.y + bl.y - tl.y };
  const grids = versions.flatMap((ver) => {
    const dim = ver * 4 + 17;
    const corners = [{ x: 3.5, y: 3.5 }, { x: dim - 3.5, y: 3.5 }, { x: 3.5, y: dim - 3.5 }];
    const flat = perspective([...corners, { x: dim - 3.5, y: dim - 3.5 }], [tl, tr, bl, br]);
    const maps = [flat];
    if (ver > 1) for (const reach of [4, 10]) {
      const a = findAlignment(b, flat, dim - 6.5, Math.min(reach, dim / 4));
      if (a) maps.unshift(perspective([...corners, { x: dim - 6.5, y: dim - 6.5 }], [tl, tr, bl, a]));
    }
    return maps.map((map) => { const m = sample(b, map, dim); return { m, dim, score: timing(m, dim) }; });
  }).sort((p, q) => q.score - p.score);
  for (const g of grids.slice(0, 6)) { if (g.score < 0.7) break; const t = decodeMatrix(g.m, g.dim); if (t) return t; }
  return null;
}

export function readQr(g: Gray): string | null {
  const side = Math.min(g.width, g.height);
  for (const [radius, bias] of [[Math.max(8, side >> 4), 0.92], [Math.max(12, side >> 3), 0.85]] as const) {
    const b = binarize(g, radius, bias);
    for (const t of triples(findFinders(b))) { const text = tryTriple(b, t); if (text) return text; }
  }
  return null;
}
