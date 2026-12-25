/**
 * Reads the text of a PDF invoice inside the phone. No fonts are drawn and no pictures are
 * read: the only goal is the words and where they stand on the page.
 *
 * Objects are found by scanning the file instead of trusting its index, because the index
 * is the part that is most often wrong in files that have passed through a mail program.
 */
import { decryptor, type Decrypt } from './pdf-crypt.ts';

export class PdfError extends Error {
  code: 'not-pdf' | 'locked' | 'no-text';
  /** A scanned invoice has no text, but its pictures may hold a QR code. Largest first. */
  images: Uint8Array[];
  constructor(code: PdfError['code'], images: Uint8Array[] = []) { super(code); this.code = code; this.images = images; }
}

/** One run of text. `y` grows downwards, `size` is the height of the letters. */
export interface Piece { x: number; x2: number; y: number; size: number; text: string }
export interface PdfText { pages: Piece[][] }

class Name { v: string; constructor(v: string) { this.v = v; } }
class Str { v: string; constructor(v: string) { this.v = v; } }
class Ref { n: number; constructor(n: number) { this.n = n; } }
class Op { v: string; constructor(v: string) { this.v = v; } }
type Dict = Map<string, Obj>;
type Obj = number | boolean | null | Name | Str | Ref | Op | Obj[] | Dict | Stream;
class Stream { dict: Dict; raw: Uint8Array; num: number; constructor(dict: Dict, raw: Uint8Array, num: number) { this.dict = dict; this.raw = raw; this.num = num; } }

const EOF = new Op('\0eof');
const isWs = (c: number) => c === 32 || c === 10 || c === 13 || c === 9 || c === 12 || c === 0;
const isDelim = (c: number) => c === 40 || c === 41 || c === 60 || c === 62 || c === 91 || c === 93 || c === 123 || c === 125 || c === 47 || c === 37;
const latin = (b: Uint8Array): string => { let s = ''; for (let i = 0; i < b.length; i += 8192) s += String.fromCharCode(...b.subarray(i, i + 8192)); return s; };
const bytesOf = (s: string): Uint8Array => { const b = new Uint8Array(s.length); for (let i = 0; i < s.length; i++) b[i] = s.charCodeAt(i); return b; };

class Lexer {
  b: Uint8Array; p: number; refs: boolean;
  constructor(b: Uint8Array, p = 0, refs = true) { this.b = b; this.p = p; this.refs = refs; }

  skip(): void {
    const { b } = this;
    for (;;) {
      while (this.p < b.length && isWs(b[this.p])) this.p++;
      if (b[this.p] !== 37) return;
      while (this.p < b.length && b[this.p] !== 10 && b[this.p] !== 13) this.p++;
    }
  }

  word(): string {
    const start = this.p;
    while (this.p < this.b.length && !isWs(this.b[this.p]) && !isDelim(this.b[this.p])) this.p++;
    return latin(this.b.subarray(start, this.p));
  }

  next(depth = 0): Obj {
    this.skip();
    const { b } = this;
    if (this.p >= b.length || depth > 60) { this.p = Math.max(this.p, depth > 60 ? b.length : 0); return EOF; }
    const c = b[this.p];
    if (c === 47) { this.p++; return new Name(this.word().replace(/#([0-9a-f]{2})/gi, (_, h: string) => String.fromCharCode(parseInt(h, 16)))); }
    if (c === 40) return this.literal();
    if (c === 60 && b[this.p + 1] === 60) {
      this.p += 2;
      const d: Dict = new Map();
      for (;;) {
        const k = this.next(depth + 1);
        if (k === EOF || (k instanceof Op && k.v === '>>')) return d;
        if (!(k instanceof Name)) continue;
        const v = this.next(depth + 1);
        if (v === EOF || (v instanceof Op && v.v === '>>')) return d;
        d.set(k.v, v);
      }
    }
    if (c === 60) {
      this.p++;
      let hex = '';
      while (this.p < b.length && b[this.p] !== 62) { if (!isWs(b[this.p])) hex += String.fromCharCode(b[this.p]); this.p++; }
      this.p++;
      if (hex.length % 2) hex += '0';
      let s = '';
      for (let i = 0; i < hex.length; i += 2) s += String.fromCharCode(parseInt(hex.slice(i, i + 2), 16) || 0);
      return new Str(s);
    }
    if (c === 62) { this.p += b[this.p + 1] === 62 ? 2 : 1; return new Op('>>'); }
    if (c === 91) {
      this.p++;
      const a: Obj[] = [];
      for (;;) {
        const v = this.next(depth + 1);
        if (v === EOF || (v instanceof Op && v.v === ']')) return a;
        a.push(v);
      }
    }
    if (c === 93) { this.p++; return new Op(']'); }
    if (isDelim(c)) { this.p++; return new Op(String.fromCharCode(c)); }
    const w = this.word();
    if (/^[+-]?(\d+\.?\d*|\.\d+)/.test(w) || /^-+\d/.test(w)) {
      const n = parseFloat(w.replace(/^-+/, '-'));
      if (this.refs && /^\d+$/.test(w)) {
        const back = this.p, m = /^\s+(\d+)\s+R(?![A-Za-z])/.exec(latin(b.subarray(this.p, this.p + 24)));
        if (m) { this.p = back + m[0].length; return new Ref(n); }
      }
      return n;
    }
    if (w === 'true') return true;
    if (w === 'false') return false;
    if (w === 'null') return null;
    return new Op(w);
  }

  literal(): Str {
    const { b } = this;
    let s = '', depth = 1;
    this.p++;
    while (this.p < b.length) {
      const c = b[this.p++];
      if (c === 92) {
        const e = b[this.p++];
        if (e >= 48 && e <= 55) {
          let n = e - 48;
          for (let i = 0; i < 2 && b[this.p] >= 48 && b[this.p] <= 55; i++) n = n * 8 + b[this.p++] - 48;
          s += String.fromCharCode(n & 255);
        } else if (e === 13) { if (b[this.p] === 10) this.p++; } else if (e !== 10) s += ({ 110: '\n', 114: '\r', 116: '\t', 98: '\b', 102: '\f' } as Record<number, string>)[e] ?? String.fromCharCode(e);
        continue;
      }
      if (c === 40) depth++;
      if (c === 41 && --depth === 0) break;
      s += String.fromCharCode(c);
    }
    return new Str(s);
  }
}

/* ── Filters ─────────────────────────────────────────────── */

/** Unpacks as far as it goes: cut or padded streams still give what came before. */
async function inflate(data: Uint8Array): Promise<Uint8Array> {
  const run = async (format: 'deflate' | 'deflate-raw', bytes: Uint8Array) => {
    const ds = new DecompressionStream(format), w = ds.writable.getWriter(), r = ds.readable.getReader(), parts: Uint8Array[] = [];
    void w.write(bytes as BufferSource).catch(() => undefined); void w.close().catch(() => undefined);
    try { for (;;) { const { done, value } = await r.read(); if (done) break; parts.push(value as Uint8Array); } } catch { /* keep what was read */ }
    const out = new Uint8Array(parts.reduce((n, x) => n + x.length, 0));
    let at = 0;
    for (const x of parts) { out.set(x, at); at += x.length; }
    return out;
  };
  const out = await run('deflate', data);
  return out.length || data.length < 3 ? out : run('deflate-raw', data.subarray(2));
}

function ascii85(b: Uint8Array): Uint8Array {
  const out: number[] = [];
  let group: number[] = [];
  const flush = (n: number) => { let v = 0; for (let i = 0; i < 5; i++) v = v * 85 + (group[i] ?? 84); for (let i = 0; i < n; i++) out.push(Math.floor(v / 256 ** (3 - i)) & 255); group = []; };
  for (const c of b) {
    if (c === 126) break;
    if (c === 122 && !group.length) { out.push(0, 0, 0, 0); continue; }
    if (c < 33 || c > 117) continue;
    group.push(c - 33);
    if (group.length === 5) flush(4);
  }
  if (group.length > 1) flush(group.length - 1);
  return Uint8Array.from(out);
}

function lzw(b: Uint8Array): Uint8Array {
  const out: number[] = [];
  let dict: number[][] = [], bits = 9, buf = 0, have = 0, prev: number[] | null = null;
  const reset = () => { dict = Array.from({ length: 258 }, (_, i) => (i < 256 ? [i] : [])); bits = 9; prev = null; };
  reset();
  for (const c of b) {
    buf = ((buf << 8) | c) & 0xffffff; have += 8;
    if (have < bits) continue;
    have -= bits;
    const code = (buf >> have) & ((1 << bits) - 1);
    if (code === 256) { reset(); continue; }
    if (code === 257) break;
    const e: number[] = dict[code] ?? (prev ? [...prev, prev[0]] : []);
    out.push(...e);
    if (prev) dict.push([...prev, e[0]]);
    prev = e;
    if (dict.length + 1 >= 1 << bits && bits < 12) bits++;
  }
  return Uint8Array.from(out);
}

/* ── Fonts ───────────────────────────────────────────────── */

const CP1252 = '€\u0081‚ƒ„…†‡ˆ‰Š‹Œ\u008dŽ\u008f\u0090‘’“”•–—˜™š›œ\u009džŸ';
const MAC = 'ÄÅÇÉÑÖÜáàâäãåçéèêëíìîïñóòôöõúùûü†°¢£§•¶ß®©™´¨≠ÆØ∞±≤≥¥µ∂∑∏π∫ªºΩæø¿¡¬√ƒ≈∆«»…\u00a0ÀÃÕŒœ–—“”‘’÷◊ÿŸ⁄€‹›ﬁﬂ‡·‚„‰ÂÊÁËÈÍÎÏÌÓÔ\uf8ffÒÚÛÙıˆ˜¯˘˙˚¸˝˛ˇ';
/** Glyph names that are not simply the letter itself. */
const GLYPHS: Record<string, string> = Object.fromEntries((
  'space:  exclam:! quotedbl:" numbersign:# dollar:$ percent:% ampersand:& quotesingle:\' parenleft:( parenright:) asterisk:* plus:+ comma:, hyphen:- period:. slash:/ '
  + 'zero:0 one:1 two:2 three:3 four:4 five:5 six:6 seven:7 eight:8 nine:9 colon:: semicolon:; less:< equal:= greater:> question:? at:@ bracketleft:[ backslash:\\ bracketright:] underscore:_ bar:| braceleft:{ braceright:} '
  + 'adieresis:ä aring:å odieresis:ö Adieresis:Ä Aring:Å Odieresis:Ö eacute:é Eacute:É egrave:è udieresis:ü Udieresis:Ü ae:æ oslash:ø AE:Æ Oslash:Ø aacute:á agrave:à acircumflex:â ccedilla:ç ecircumflex:ê edieresis:ë iacute:í ntilde:ñ oacute:ó ocircumflex:ô uacute:ú germandbls:ß '
  + 'endash:– emdash:— minus:- quoteright:’ quoteleft:‘ quotedblleft:“ quotedblright:” bullet:• degree:° section:§ periodcentered:· Euro:€ sterling:£ copyright:© registered:® trademark:™ fi:fi fl:fl ff:ff ffi:ffi ffl:ffl ellipsis:… nbspace:\u00a0 sfthyphen:- guillemotright:» guillemotleft:«'
).split(/ (?=\w+:)/).map((p) => { const i = p.indexOf(':'); return [p.slice(0, i), p.slice(i + 1) || ' ']; }));

function glyph(name: string): string {
  if (name.length === 1) return name;
  const g = GLYPHS[name] ?? GLYPHS[name.split('.')[0]];
  if (g) return g;
  const u = /^(?:uni|u)([0-9A-F]{4,6})/.exec(name);
  return u ? String.fromCodePoint(parseInt(u[1].slice(0, u[0].startsWith('uni') ? 4 : 6), 16)) : '';
}

const utf16 = (s: string): string => { let o = ''; for (let i = 0; i + 1 < s.length; i += 2) o += String.fromCharCode((s.charCodeAt(i) << 8) | s.charCodeAt(i + 1)); return o; };
const num = (s: string): number => { let n = 0; for (let i = 0; i < s.length; i++) n = n * 256 + s.charCodeAt(i); return n; };

/** The table that says which letter each code in the font stands for. */
function readCMap(b: Uint8Array): { map: Map<number, string>; bytes: number } {
  const map = new Map<number, string>(), lx = new Lexer(b, 0, false);
  let stack: Obj[] = [], bytes = 0;
  for (let t = lx.next(); t !== EOF; t = lx.next()) {
    if (!(t instanceof Op)) { stack.push(t); continue; }
    if (t.v === 'endcodespacerange') { const s = stack.find((x): x is Str => x instanceof Str); if (s) bytes = s.v.length; }
    if (t.v === 'endbfchar') for (let i = 0; i + 1 < stack.length; i += 2) {
      const [a, u] = [stack[i], stack[i + 1]];
      if (a instanceof Str && u instanceof Str) { map.set(num(a.v), utf16(u.v)); bytes ||= a.v.length; }
    }
    if (t.v === 'endbfrange') for (let i = 0; i + 2 < stack.length; i += 3) {
      const [a, z, u] = [stack[i], stack[i + 1], stack[i + 2]];
      if (!(a instanceof Str) || !(z instanceof Str)) continue;
      const from = num(a.v), to = Math.min(num(z.v), from + 65535);
      bytes ||= a.v.length;
      if (u instanceof Str) { const s = utf16(u.v), last = s.charCodeAt(s.length - 1); for (let c = from; c <= to; c++) map.set(c, s.slice(0, -1) + String.fromCharCode(last + c - from)); }
      else if (Array.isArray(u)) u.forEach((x, k) => { if (x instanceof Str) map.set(from + k, utf16(x.v)); });
    }
    stack = [];
  }
  return { map, bytes };
}

interface Font { bytes: number; text: (code: number) => string; width: (code: number) => number }

/* ── The file ────────────────────────────────────────────── */

class Pdf {
  objs = new Map<number, { at: number; v: Obj }>();
  trailer: Dict = new Map();
  decrypt: Decrypt | null = null;
  fonts = new Map<Dict, Font>();

  get(o: Obj | undefined): Obj { let v: Obj = o ?? null; for (let i = 0; v instanceof Ref && i < 20; i++) v = this.objs.get(v.n)?.v ?? null; return v; }
  dict(o: Obj | undefined): Dict | null { const v = this.get(o); return v instanceof Map ? v : v instanceof Stream ? v.dict : null; }
  list(o: Obj | undefined): Obj[] { const v = this.get(o); return Array.isArray(v) ? v : []; }
  num(o: Obj | undefined, or = 0): number { const v = this.get(o); return typeof v === 'number' && Number.isFinite(v) ? v : or; }
  name(o: Obj | undefined): string { const v = this.get(o); return v instanceof Name ? v.v : ''; }

  async data(s: Stream): Promise<Uint8Array> {
    let b = s.raw;
    if (this.decrypt && this.name(s.dict.get('Type')) !== 'XRef') b = await this.decrypt(b, s.num);
    const f = this.get(s.dict.get('Filter')), filters = Array.isArray(f) ? f.map((x) => this.name(x)) : f instanceof Name ? [f.v] : [];
    for (const x of filters) {
      if (x === 'FlateDecode' || x === 'Fl') b = await inflate(b);
      else if (x === 'ASCII85Decode' || x === 'A85') b = ascii85(b[0] === 60 && b[1] === 126 ? b.subarray(2) : b);
      else if (x === 'ASCIIHexDecode' || x === 'AHx') b = bytesOf((new Lexer(bytesOf('<' + latin(b).replace(/>[\s\S]*$/, '') + '>')).next() as Str).v);
      else if (x === 'LZWDecode' || x === 'LZW') b = lzw(b);
      else if (x !== 'Crypt') return new Uint8Array();
    }
    return b;
  }

  async load(b: Uint8Array): Promise<void> {
    const s = latin(b), re = /(?:^|[\s>\])])(\d{1,8})\s+\d{1,5}\s+obj\b|\btrailer\b/g;
    const packed: { at: number; s: Stream }[] = [], lengths: { st: Stream; from: number }[] = [];
    let m: RegExpExecArray | null;
    while ((m = re.exec(s))) {
      const lx = new Lexer(b, m.index + m[0].length), v = lx.next();
      if (!m[1]) { if (v instanceof Map) for (const [k, x] of v) this.trailer.set(k, x); re.lastIndex = lx.p; continue; }
      const n = Number(m[1]);
      let value = v;
      lx.skip();
      if (v instanceof Map && s.startsWith('stream', lx.p)) {
        let from = lx.p + 6;
        if (b[from] === 13) from++;
        if (b[from] === 10) from++;
        const len = v.get('Length'), end = typeof len === 'number' ? from + len : -1;
        const ok = end > 0 && /^\s*endstream/.test(s.slice(end, end + 14));
        const stop = ok ? end : s.indexOf('endstream', from);
        const st = new Stream(v, b.subarray(from, stop < 0 ? b.length : stop), n);
        if (!ok) lengths.push({ st, from });
        value = st; lx.p = stop < 0 ? b.length : stop;
        if (v.get('Type') instanceof Name && (v.get('Type') as Name).v === 'ObjStm') packed.push({ at: m.index, s: st });
        if (v.get('Type') instanceof Name && (v.get('Type') as Name).v === 'XRef') for (const [k, x] of v) this.trailer.set(k, x);
      }
      this.objs.set(n, { at: m.index, v: value });
      re.lastIndex = Math.max(re.lastIndex, lx.p);
    }
    // The length is often written as its own object, which is only known now.
    for (const { st, from } of lengths) { const len = this.num(st.dict.get('Length'), -1); if (len >= 0 && /^\s*endstream/.test(s.slice(from + len, from + len + 14))) st.raw = b.subarray(from, from + len); }

    if (this.trailer.has('Encrypt')) {
      const enc = this.dict(this.trailer.get('Encrypt')), id = this.list(this.trailer.get('ID'))[0];
      const str = (k: string) => { const v = this.get(enc?.get(k)); return v instanceof Str ? bytesOf(v.v) : new Uint8Array(); };
      const cf = this.dict(this.dict(enc?.get('CF'))?.get(this.name(enc?.get('StmF'))));
      this.decrypt = enc && await decryptor({
        v: this.num(enc.get('V')), r: this.num(enc.get('R')), bits: this.num(enc.get('Length'), 40), p: this.num(enc.get('P')), o: str('O'), u: str('U'), ue: str('UE'),
        id: id instanceof Str ? bytesOf(id.v) : new Uint8Array(), method: this.name(cf?.get('CFM')), metadata: this.get(enc.get('EncryptMetadata')) !== false,
      });
      if (!this.decrypt) throw new PdfError('locked');
    }
    for (const { at, s: st } of packed) {
      const body = await this.data(st), first = this.num(st.dict.get('First')), head = new Lexer(body, 0, false);
      for (let i = this.num(st.dict.get('N')); i > 0; i--) {
        const n = head.next(), off = head.next();
        if (typeof n !== 'number' || typeof off !== 'number') break;
        const old = this.objs.get(n);
        if (!old || old.at < at) this.objs.set(n, { at, v: new Lexer(body, first + off).next() });
      }
    }
  }

  /** Photographs are stored as ordinary JPEG files. */
  async jpegs(): Promise<Uint8Array[]> {
    const out: Uint8Array[] = [];
    for (const { v } of this.objs.values()) {
      if (!(v instanceof Stream) || this.name(v.dict.get('Subtype')) !== 'Image') continue;
      const f = this.get(v.dict.get('Filter')), last = Array.isArray(f) ? this.name(f[f.length - 1]) : f instanceof Name ? f.v : '';
      if (last !== 'DCTDecode' && last !== 'DCT') continue;
      const rest = new Stream(new Map(v.dict).set('Filter', Array.isArray(f) ? f.slice(0, -1) : null), v.raw, v.num);
      out.push(await this.data(rest));
    }
    return out.sort((a, b) => b.length - a.length).slice(0, 4);
  }

  pages(): { page: Dict; res: Dict | null }[] {
    const out: { page: Dict; res: Dict | null }[] = [], seen = new Set<Dict>();
    const walk = (o: Obj | undefined, res: Dict | null, depth: number) => {
      const d = this.dict(o);
      if (!d || seen.has(d) || depth > 30 || out.length > 40) return;
      seen.add(d);
      const own = this.dict(d.get('Resources')) ?? res;
      if (d.has('Kids')) for (const k of this.list(d.get('Kids'))) walk(k, own, depth + 1);
      else out.push({ page: d, res: own });
    };
    const root = this.dict(this.trailer.get('Root')) ?? [...this.objs.values()].map((x) => this.dict(x.v)).find((d) => d && this.name(d.get('Type')) === 'Catalog');
    walk(root?.get('Pages'), null, 0);
    if (!out.length) for (const { v } of this.objs.values()) if (v instanceof Map && this.name(v.get('Type')) === 'Page') out.push({ page: v, res: this.dict(v.get('Resources')) });
    return out;
  }

  async font(d: Dict): Promise<Font> {
    const known = this.fonts.get(d);
    if (known) return known;
    const type0 = this.name(d.get('Subtype')) === 'Type0', tu = this.get(d.get('ToUnicode'));
    const cmap = tu instanceof Stream ? readCMap(await this.data(tu)) : null;
    const widths = new Map<number, number>();
    let fallback = 500, text: (c: number) => string;
    if (type0) {
      const sub = this.dict(this.list(d.get('DescendantFonts'))[0]);
      fallback = this.num(sub?.get('DW'), 1000);
      const w = this.list(sub?.get('W'));
      for (let i = 0; i < w.length;) {
        const from = this.num(w[i]), nxt = this.get(w[i + 1]);
        if (Array.isArray(nxt)) { nxt.forEach((x, k) => widths.set(from + k, this.num(x))); i += 2; }
        else { for (let c = from; c <= Math.min(this.num(nxt), from + 65535); c++) widths.set(c, this.num(w[i + 2])); i += 3; }
      }
      text = (c) => cmap?.map.get(c) ?? '';
    } else {
      const enc = this.get(d.get('Encoding')), base = enc instanceof Name ? enc.v : this.name(this.dict(enc)?.get('BaseEncoding')), diff = new Map<number, string>();
      let code = 0;
      for (const x of this.list(this.dict(enc)?.get('Differences'))) { const v = this.get(x); if (typeof v === 'number') code = v; else if (v instanceof Name) { const g = glyph(v.v) || String.fromCharCode(Number(/^[a-z]{1,2}(\d{2,3})$/i.exec(v.v)?.[1] ?? 0)); if (g !== '\0') diff.set(code, g); code++; } }
      const first = this.num(d.get('FirstChar')), scale = this.name(d.get('Subtype')) === 'Type3' ? 1000 * Math.abs(this.num(this.list(d.get('FontMatrix'))[0], 0.001)) : 1;
      this.list(d.get('Widths')).forEach((x, i) => widths.set(first + i, this.num(x) * scale));
      const high = base === 'MacRomanEncoding' ? (c: number) => MAC[c - 128] : (c: number) => (c < 160 ? CP1252[c - 128] : String.fromCharCode(c));
      text = (c) => cmap?.map.get(c) ?? diff.get(c) ?? (c < 32 ? '' : c < 128 ? String.fromCharCode(c) : high(c) ?? '');
      // The fourteen standard fonts carry no widths. These are close enough to see the gaps.
      if (!widths.size) for (let c = 32; c < 256; c++) widths.set(c, /[ .,:;iIjl!|'ftr()/-]/.test(String.fromCharCode(c)) ? 278 : /[mwMW@%]/.test(String.fromCharCode(c)) ? 850 : c >= 65 && c <= 90 ? 690 : 545);
    }
    const f: Font = { bytes: type0 ? cmap?.bytes || 2 : 1, text, width: (c) => widths.get(c) ?? fallback };
    this.fonts.set(d, f);
    return f;
  }
}

/* ── Drawing instructions → pieces of text ───────────────── */

type Matrix = [number, number, number, number, number, number];
const mul = (a: Matrix, b: Matrix): Matrix => [a[0] * b[0] + a[1] * b[2], a[0] * b[1] + a[1] * b[3], a[2] * b[0] + a[3] * b[2], a[2] * b[1] + a[3] * b[3], a[4] * b[0] + a[5] * b[2] + b[4], a[4] * b[1] + a[5] * b[3] + b[5]];
/** A piece before the page is turned the right way up. `dir` is quarter turns counted from ordinary text. */
interface Raw { x: number; y: number; x2: number; y2: number; size: number; text: string; dir: number }

async function run(pdf: Pdf, body: Uint8Array, res: Dict | null, base: Matrix, out: Raw[], depth: number): Promise<void> {
  interface State { ctm: Matrix; font: Font | null; size: number; tc: number; tw: number; tz: number; tl: number; rise: number }
  let st: State = { ctm: base, font: null, size: 1, tc: 0, tw: 0, tz: 1, tl: 0, rise: 0 }, tm: Matrix = [1, 0, 0, 1, 0, 0], tlm = tm, args: Obj[] = [];
  const saved: State[] = [], fonts = pdf.dict(res?.get('Font')), forms = pdf.dict(res?.get('XObject'));
  const lx = new Lexer(body, 0, false);
  const n = (i: number) => { const v = args[i]; return typeof v === 'number' ? v : 0; };
  const move = (x: number, y: number) => { tlm = mul([1, 0, 0, 1, x, y], tlm); tm = tlm; };
  const show = (s: string) => {
    const f = st.font;
    if (!f) return;
    const at = mul([st.size * st.tz, 0, 0, st.size, 0, st.rise], mul(tm, st.ctm));
    let text = '', go = 0;
    for (let i = 0; i + f.bytes <= s.length; i += f.bytes) {
      const c = num(s.slice(i, i + f.bytes));
      text += f.text(c);
      go += (f.width(c) / 1000) * st.size + st.tc + (f.bytes === 1 && c === 32 ? st.tw : 0);
    }
    tm = mul([1, 0, 0, 1, go * st.tz, 0], tm);
    const end = mul(tm, st.ctm), size = Math.hypot(at[2], at[3]), dir = Math.abs(at[0]) >= Math.abs(at[1]) ? (at[0] >= 0 ? 0 : 2) : at[1] > 0 ? 1 : 3;
    if (text.trim() && size > 0.5) out.push({ x: at[4], y: at[5], x2: end[4], y2: end[5], size, text, dir });
  };
  for (let t = lx.next(); t !== EOF; t = lx.next()) {
    if (!(t instanceof Op)) { args.push(t); if (args.length > 2000) args = []; continue; }
    switch (t.v) {
      case 'q': saved.push({ ...st }); break;
      case 'Q': st = saved.pop() ?? st; break;
      case 'cm': st.ctm = mul([n(0), n(1), n(2), n(3), n(4), n(5)], st.ctm); break;
      case 'BT': tm = [1, 0, 0, 1, 0, 0]; tlm = tm; break;
      case 'Tf': { const d = args[0] instanceof Name ? pdf.dict(fonts?.get(args[0].v)) : null; st.font = d ? await pdf.font(d) : null; st.size = n(1); break; }
      case 'Tc': st.tc = n(0); break;
      case 'Tw': st.tw = n(0); break;
      case 'Tz': st.tz = n(0) / 100; break;
      case 'TL': st.tl = n(0); break;
      case 'Ts': st.rise = n(0); break;
      case 'Td': move(n(0), n(1)); break;
      case 'TD': st.tl = -n(1); move(n(0), n(1)); break;
      case 'Tm': tm = [n(0), n(1), n(2), n(3), n(4), n(5)]; tlm = tm; break;
      case 'T*': move(0, -st.tl); break;
      case 'Tj': if (args[0] instanceof Str) show(args[0].v); break;
      case "'": move(0, -st.tl); if (args[0] instanceof Str) show(args[0].v); break;
      case '"': st.tw = n(0); st.tc = n(1); move(0, -st.tl); if (args[2] instanceof Str) show(args[2].v); break;
      case 'TJ': if (Array.isArray(args[0])) for (const x of args[0]) { if (x instanceof Str) show(x.v); else if (typeof x === 'number') tm = mul([1, 0, 0, 1, (-x / 1000) * st.size * st.tz, 0], tm); } break;
      case 'Do': {
        const f = args[0] instanceof Name ? pdf.get(forms?.get(args[0].v)) : null;
        if (f instanceof Stream && pdf.name(f.dict.get('Subtype')) === 'Form' && depth < 6) {
          const m = pdf.list(f.dict.get('Matrix')).map((x) => pdf.num(x));
          await run(pdf, await pdf.data(f), pdf.dict(f.dict.get('Resources')) ?? res, m.length === 6 ? mul(m as Matrix, st.ctm) : st.ctm, out, depth + 1);
        }
        break;
      }
      case 'ID': { // a picture in the middle of the instructions
        while (lx.p < body.length && !(body[lx.p] === 69 && body[lx.p + 1] === 73 && isWs(body[lx.p - 1]) && (lx.p + 2 >= body.length || isWs(body[lx.p + 2])))) lx.p++;
        lx.p += 2; break;
      }
    }
    args = [];
  }
}

/** Turns the page so that most of its text reads from left to right, and drops the rest. */
function upright(raw: Raw[]): Piece[] {
  const count = [0, 0, 0, 0];
  for (const r of raw) count[r.dir] += r.text.length;
  const dir = count.indexOf(Math.max(...count));
  const seen = new Set<string>(), out: Piece[] = [];
  for (const r of raw) {
    if (r.dir !== dir) continue;
    const [x, y, x2] = dir === 0 ? [r.x, -r.y, r.x2] : dir === 1 ? [r.y, r.x, r.y2] : dir === 2 ? [-r.x, r.y, -r.x2] : [-r.y, -r.x, -r.y2];
    // Bold is sometimes made by drawing the same words twice, a hair apart.
    const key = `${r.text}|${Math.round(x / 2)}|${Math.round(y / 2)}`;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push({ x, x2: Math.max(x2, x), y, size: r.size, text: r.text });
  }
  return out;
}

export async function readPdf(bytes: Uint8Array): Promise<PdfText> {
  if (!latin(bytes.subarray(0, 1024)).includes('%PDF-')) throw new PdfError('not-pdf');
  const pdf = new Pdf();
  await pdf.load(bytes);
  const pages: Piece[][] = [];
  for (const { page, res } of pdf.pages().slice(0, 12)) {
    const c = pdf.get(page.get('Contents')), raw: Raw[] = [], parts: string[] = [];
    for (const x of Array.isArray(c) ? c : [c]) { const v = pdf.get(x); if (v instanceof Stream) parts.push(latin(await pdf.data(v))); }
    await run(pdf, bytesOf(parts.join('\n')), res, [1, 0, 0, 1, 0, 0], raw, 0);
    pages.push(upright(raw));
  }
  if (!pages.some((p) => p.reduce((n, x) => n + x.text.trim().length, 0) > 12)) throw new PdfError('no-text', await pdf.jpegs());
  return { pages };
}

/* ── Pieces → lines, cells and an invoice the text reader understands ── */

export interface Cell { x: number; x2: number; y: number; size: number; text: string }

/** Pieces on the same height become a line, split into cells where the gap is wide. */
export function toLines(pieces: Piece[]): Cell[][] {
  const rows: Piece[][] = [];
  for (const p of [...pieces].sort((a, b) => a.y - b.y || a.x - b.x)) {
    const row = rows[rows.length - 1], ref = row?.[0];
    if (ref && Math.abs(p.y - ref.y) < 0.45 * Math.min(p.size, ref.size)) row.push(p); else rows.push([p]);
  }
  return rows.map((row) => {
    const cells: Cell[] = [];
    for (const p of row.sort((a, b) => a.x - b.x)) {
      const last = cells[cells.length - 1], gap = last ? p.x - last.x2 : 0, s = last ? Math.min(p.size, last.size) : 0;
      if (last && gap < 1.1 * s) { last.text += (gap > 0.16 * s && !/\s$/.test(last.text) && !/^\s/.test(p.text) ? ' ' : '') + p.text; last.x2 = Math.max(last.x2, p.x2); }
      else cells.push({ ...p });
    }
    return cells.map((c) => ({ ...c, text: c.text.replace(/[\s\u00a0]+/g, ' ').trim() })).filter((c) => c.text);
  }).filter((l) => l.length);
}

const SUM = '\\d{1,3}(?:[ .]?\\d{3})*(?:[.,:]\\d{2})?(?: ?(?:kr|sek|:-))?';
/** What the common headings on an invoice are called, and what their value looks like. */
const FIELDS: { label: string; head: RegExp; value: RegExp }[] = [
  { label: 'Förfallodatum', head: /^(?:förfallodatum|förfallodag|förfaller(?: den)?|sista betalnings?dag|betalas senast|betala senast|oss tillhanda(?: senast)?|dras (?:den|från kontot))$/i, value: /^(?:20\d{2}[-/.]\d{1,2}[-/.]\d{1,2}|20\d{6}|\d{2}-\d{2}-\d{2}|\d{1,2}[/.]\d{1,2}[/. -]20\d{2}|\d{1,2}\.? [a-zåäö]{3,9}\.?(?: 20\d{2})?)$/i },
  { label: 'Att betala', head: /^(?:(?:summa |belopp |totalt )?att betala(?: \(?(?:sek|kr|kronor)\)?)?|(?:faktura|total)?belopp att betala|slutsumma|totalt att betala|fakturabelopp|totalbelopp|att betala, kr)$/i, value: new RegExp(`^(?:(?:sek|kr) )?${SUM}$`, 'i') },
  { label: 'OCR', head: /^(?:ocr(?:[- ]?(?:nummer|nr|referens))?|ocr ?\/ ?referens(?:nummer)?|betalningsreferens|referensnummer(?: \(?ocr\)?)?|ange (?:alltid )?(?:ocr|referens)(?:[- ]?nummer|[- ]?nr)?.*|fakturanummer ?\/ ?ocr|fakturanr ?\/ ?ocr|ocr ?\/ ?fakturan(?:umme)?r)$/i, value: /^\d[\d ]{3,30}$/ },
  { label: 'Bankgiro', head: /^(?:(?:till )?(?:bankgiro|bg)(?:nummer|nr|konto)?)$/i, value: /^\d{3,4} ?- ?\d{4}$/ },
  { label: 'Plusgiro', head: /^(?:(?:till )?(?:plusgiro|pg)(?:nummer|nr|konto)?)$/i, value: /^\d[\d ]{0,8} ?- ?\d$/ },
  { label: 'Betalningsmottagare', head: /^(?:betalnings?mottagare|mottagare|betalas till)$/i, value: /^(?=.*[a-zåäö]{2})[^\d:]{3,48}$/i },
];

/**
 * The text of an invoice, in reading order, with the important fields first. On paper a value
 * stands to the right of its heading or right below it, which plain text does not show.
 */
export function invoiceText(pdf: PdfText): string {
  const text: string[] = [], pairs = new Map<string, string>();
  for (const page of pdf.pages) {
    const lines = toLines(page), cells = lines.flat();
    for (const l of lines) text.push(l.map((c) => c.text).join('  '));
    for (const l of lines) for (let i = 0; i < l.length; i++) {
      const c = l[i], head = c.text.replace(/\s*[:.]+$/, '').trim(), f = FIELDS.find((x) => x.head.test(head));
      if (!f || pairs.has(f.label)) continue;
      const right = l[i + 1], h = c.size;
      const below = cells.filter((b) => b.y > c.y + 0.5 * h && b.y - c.y < 3.4 * Math.max(h, b.size) && b.x < c.x2 + 0.5 * h && b.x2 > c.x - 0.5 * h).sort((a, b) => a.y - b.y || Math.abs(a.x - c.x) - Math.abs(b.x - c.x));
      const value = [right, ...below.slice(0, 2)].find((x) => x && f.value.test(x.text));
      if (value) pairs.set(f.label, value.text);
    }
  }
  return [...[...pairs].map(([k, v]) => `${k}: ${v}`), ...text].join('\n');
}
