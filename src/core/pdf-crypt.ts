/**
 * Many invoices are "protected" against editing but open without a password. Their content
 * is still encrypted, with a key that anyone can work out from the file. This works out that
 * key. A file that really needs a password gives null.
 */
export interface EncryptInfo { v: number; r: number; bits: number; p: number; o: Uint8Array; u: Uint8Array; ue: Uint8Array; id: Uint8Array; method: string; metadata: boolean }
export type Decrypt = (data: Uint8Array, num: number) => Promise<Uint8Array>;

const PAD = Uint8Array.from([0x28, 0xbf, 0x4e, 0x5e, 0x4e, 0x75, 0x8a, 0x41, 0x64, 0x00, 0x4e, 0x56, 0xff, 0xfa, 0x01, 0x08, 0x2e, 0x2e, 0x00, 0xb6, 0xd0, 0x68, 0x3e, 0x80, 0x2f, 0x0c, 0xa9, 0xfe, 0x64, 0x53, 0x69, 0x7a]);
const join = (...a: (Uint8Array | number[])[]): Uint8Array => { const out = new Uint8Array(a.reduce((n, x) => n + x.length, 0)); let at = 0; for (const x of a) { out.set(x, at); at += x.length; } return out; };
const same = (a: Uint8Array, b: Uint8Array) => a.length === b.length && a.every((x, i) => x === b[i]);

const SHIFT = [7, 12, 17, 22, 5, 9, 14, 20, 4, 11, 16, 23, 6, 10, 15, 21];
const SINE = Array.from({ length: 64 }, (_, i) => Math.floor(Math.abs(Math.sin(i + 1)) * 2 ** 32) | 0);
export function md5(msg: Uint8Array): Uint8Array {
  const len = msg.length, m = new Uint8Array(((len + 8) >> 6) * 64 + 64), dv = new DataView(m.buffer), h = [0x67452301, 0xefcdab89 | 0, 0x98badcfe | 0, 0x10325476];
  m.set(msg); m[len] = 0x80;
  dv.setUint32(m.length - 8, len * 8, true); dv.setUint32(m.length - 4, Math.floor(len / 2 ** 29), true);
  for (let at = 0; at < m.length; at += 64) {
    let [a, b, c, d] = h;
    for (let i = 0; i < 64; i++) {
      const round = i >> 4;
      const f = round === 0 ? (b & c) | (~b & d) : round === 1 ? (d & b) | (~d & c) : round === 2 ? b ^ c ^ d : c ^ (b | ~d);
      const g = round === 0 ? i : round === 1 ? (5 * i + 1) % 16 : round === 2 ? (3 * i + 5) % 16 : (7 * i) % 16;
      const x = (a + f + SINE[i] + dv.getInt32(at + g * 4, true)) | 0, s = SHIFT[round * 4 + (i % 4)];
      a = d; d = c; c = b; b = (b + ((x << s) | (x >>> (32 - s)))) | 0;
    }
    h[0] = (h[0] + a) | 0; h[1] = (h[1] + b) | 0; h[2] = (h[2] + c) | 0; h[3] = (h[3] + d) | 0;
  }
  const out = new Uint8Array(16), o = new DataView(out.buffer);
  h.forEach((x, i) => o.setInt32(i * 4, x, true));
  return out;
}

export function rc4(key: Uint8Array, data: Uint8Array): Uint8Array {
  const s = Uint8Array.from({ length: 256 }, (_, i) => i), out = new Uint8Array(data.length);
  for (let i = 0, j = 0; i < 256; i++) { j = (j + s[i] + key[i % key.length]) & 255; [s[i], s[j]] = [s[j], s[i]]; }
  for (let n = 0, i = 0, j = 0; n < data.length; n++) { i = (i + 1) & 255; j = (j + s[i]) & 255; [s[i], s[j]] = [s[j], s[i]]; out[n] = data[n] ^ s[(s[i] + s[j]) & 255]; }
  return out;
}

const ZERO = new Uint8Array(16);
async function aesEncrypt(key: Uint8Array, iv: Uint8Array, data: Uint8Array): Promise<Uint8Array> {
  const k = await crypto.subtle.importKey('raw', key as BufferSource, 'AES-CBC', false, ['encrypt']);
  return new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-CBC', iv: iv as BufferSource }, k, data as BufferSource));
}
/** The browser insists on correct padding, so a block that decrypts to padding is added at the end. */
async function aesDecrypt(key: Uint8Array, iv: Uint8Array, data: Uint8Array): Promise<Uint8Array> {
  const whole = data.subarray(0, data.length & ~15);
  if (!whole.length) return new Uint8Array();
  const tail = await aesEncrypt(key, whole.subarray(-16), new Uint8Array());
  const k = await crypto.subtle.importKey('raw', key as BufferSource, 'AES-CBC', false, ['decrypt']);
  return new Uint8Array(await crypto.subtle.decrypt({ name: 'AES-CBC', iv: iv as BufferSource }, k, join(whole, tail) as BufferSource));
}
const aesStream = async (key: Uint8Array, data: Uint8Array): Promise<Uint8Array> => {
  if (data.length < 32) return new Uint8Array();
  const out = await aesDecrypt(key, data.subarray(0, 16), data.subarray(16)), pad = out[out.length - 1];
  return pad >= 1 && pad <= 16 ? out.subarray(0, out.length - pad) : out;
};

const sha = async (bits: 256 | 384 | 512, b: Uint8Array) => new Uint8Array(await crypto.subtle.digest(`SHA-${bits}`, b as BufferSource));
/** The slow hash of the newest PDF versions, for an empty password. */
async function hash6(salt: Uint8Array, r: number): Promise<Uint8Array> {
  let k = await sha(256, salt);
  if (r < 6) return k;
  for (let i = 0, last = 0; i < 64 || last > i - 32; i++) {
    const block = join(...Array.from({ length: 64 }, () => k));
    const e = (await aesEncrypt(k.subarray(0, 16), k.subarray(16, 32), block)).subarray(0, block.length);
    k = await sha(([256, 384, 512] as const)[e.subarray(0, 16).reduce((a, x) => a + x, 0) % 3], e);
    last = e[e.length - 1];
  }
  return k.subarray(0, 32);
}

export async function decryptor(e: EncryptInfo): Promise<Decrypt | null> {
  if (e.v === 5) {
    if (!same(await hash6(e.u.subarray(32, 40), e.r), e.u.subarray(0, 32))) return null;
    const key = await aesDecrypt(await hash6(e.u.subarray(40, 48), e.r), ZERO, e.ue.subarray(0, 32));
    return (data) => aesStream(key, data);
  }
  if (e.v < 1 || e.v > 4) return null;
  const n = e.r === 2 ? 5 : e.v === 4 ? 16 : Math.min(16, Math.max(5, e.bits >> 3));
  let k = md5(join(PAD, e.o.subarray(0, 32), [e.p & 255, (e.p >> 8) & 255, (e.p >> 16) & 255, (e.p >> 24) & 255], e.id, e.r >= 4 && !e.metadata ? [255, 255, 255, 255] : []));
  if (e.r >= 3) for (let i = 0; i < 50; i++) k = md5(k.subarray(0, n));
  const key = k.slice(0, n);
  if (e.r === 2) { if (!same(rc4(key, PAD), e.u.subarray(0, 32))) return null; } else {
    let x = md5(join(PAD, e.id));
    for (let i = 0; i < 20; i++) x = rc4(key.map((b) => b ^ i), x);
    if (!same(x, e.u.subarray(0, 16))) return null;
  }
  const aes = e.v === 4 && e.method === 'AESV2';
  if (e.v === 4 && !aes && e.method !== 'V2') return async (data) => data;
  return async (data, num) => {
    const own = md5(join(key, [num & 255, (num >> 8) & 255, (num >> 16) & 255, 0, 0], aes ? [0x73, 0x41, 0x6c, 0x54] : [])).subarray(0, Math.min(16, n + 5));
    return aes ? aesStream(own, data) : rc4(own, data);
  };
}
