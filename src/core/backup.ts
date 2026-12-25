import { readData } from './validate.ts';
import type { Data } from './types.ts';

export const FORMAT = 1;
const ITERATIONS = 310_000;

export interface BackupFile { id: string; name: string; type: string; base64: string }
interface Plain { app: 'brakoll'; format: number; exportedAt: string; data: Data; files: BackupFile[] }
interface Sealed { app: 'brakoll'; format: number; exportedAt: string; sealed: { salt: string; iv: string; iterations: number; body: string } }

export class BackupError extends Error {
  code: 'not-json' | 'not-ours' | 'too-new' | 'needs-password' | 'wrong-password';
  constructor(code: BackupError['code']) { super(code); this.code = code; }
}

export function toBase64(bytes: Uint8Array): string {
  let s = '';
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(s);
}
export function fromBase64(s: string): Uint8Array<ArrayBuffer> {
  const bin = atob(s);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

async function key(password: string, salt: Uint8Array<ArrayBuffer>, iterations: number): Promise<CryptoKey> {
  const raw = await crypto.subtle.importKey('raw', new TextEncoder().encode(password.normalize('NFKC')), 'PBKDF2', false, ['deriveKey']);
  return crypto.subtle.deriveKey({ name: 'PBKDF2', hash: 'SHA-256', salt, iterations }, raw, { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
}

/** The lock belongs to one phone. It is never written to a file that can be moved. */
const withoutLock = (d: Data): Data => ({ ...d, settings: { ...d.settings, lock: null } });

export async function makeBackup(data: Data, files: BackupFile[], password: string, now: Date): Promise<string> {
  const plain: Plain = { app: 'brakoll', format: FORMAT, exportedAt: now.toISOString(), data: withoutLock(data), files };
  if (!password) return JSON.stringify(plain);
  const salt = crypto.getRandomValues(new Uint8Array(16)), iv = crypto.getRandomValues(new Uint8Array(12));
  const body = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, await key(password, salt, ITERATIONS), new TextEncoder().encode(JSON.stringify(plain)));
  const sealed: Sealed = { app: 'brakoll', format: FORMAT, exportedAt: plain.exportedAt, sealed: { salt: toBase64(salt), iv: toBase64(iv), iterations: ITERATIONS, body: toBase64(new Uint8Array(body)) } };
  return JSON.stringify(sealed);
}

export async function openBackup(text: string, password = ''): Promise<{ data: Data; files: BackupFile[]; exportedAt: string; dropped: number }> {
  let raw: Partial<Plain & Sealed>;
  try { raw = JSON.parse(text); } catch { throw new BackupError('not-json'); }
  if (!raw || typeof raw !== 'object' || raw.app !== 'brakoll') throw new BackupError('not-ours');
  if (typeof raw.format !== 'number' || raw.format > FORMAT) throw new BackupError('too-new');
  if (raw.sealed) {
    if (!password) throw new BackupError('needs-password');
    const s = raw.sealed;
    let inner: string;
    try {
      const iterations = Math.min(5_000_000, Math.max(1, Number(s.iterations) || ITERATIONS));
      const open = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: fromBase64(s.iv) }, await key(password, fromBase64(s.salt), iterations), fromBase64(s.body));
      inner = new TextDecoder().decode(open);
    } catch { throw new BackupError('wrong-password'); }
    raw = JSON.parse(inner);
  }
  const { data, dropped } = readData(raw.data);
  const files = (Array.isArray(raw.files) ? raw.files : []).filter((f) => f && typeof f.id === 'string' && typeof f.base64 === 'string');
  return { data: withoutLock(data), files, exportedAt: String(raw.exportedAt ?? ''), dropped };
}

export async function hashPin(pin: string, saltB64: string): Promise<string> {
  const raw = await crypto.subtle.importKey('raw', new TextEncoder().encode(pin), 'PBKDF2', false, ['deriveBits']);
  const bits = await crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt: fromBase64(saltB64), iterations: 150_000 }, raw, 256);
  return toBase64(new Uint8Array(bits));
}
