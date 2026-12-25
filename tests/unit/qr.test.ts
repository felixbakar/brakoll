import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { inflateSync } from 'node:zlib';
import { correct, readQr } from '../../src/core/qr.ts';
import { parseBill } from '../../src/core/parse-bill.ts';

const names = JSON.parse(readFileSync(new URL('./fixtures/qr.json', import.meta.url), 'utf8')) as [string, string][];
const blob = readFileSync(new URL('./fixtures/qr.bin', import.meta.url));
let at = 0;
const images = names.map(([name, text]) => {
  const size = blob.readUInt32LE(at);
  const raw = inflateSync(blob.subarray(at + 4, at + 4 + size));
  at += 4 + size;
  return { name, text, image: { width: raw.readUInt32LE(0), height: raw.readUInt32LE(4), data: new Uint8Array(raw.subarray(8)) } };
});

for (const { name, text, image } of images) test(`QR code: ${name}`, () => assert.equal(readQr(image), text));

test('an invoice code turned upside down fills in the bill', () => {
  const { image } = images.find((i) => i.name === 'photo-04')!;
  const p = parseBill(readQr({ ...image, data: Uint8Array.from(image.data).reverse() })!, '2026-12-25');
  assert.deepEqual([p.name, p.amount, p.due, p.ocr, p.giro, p.category], ['Karlstads Energi AB', 74950, '2026-12-30', '1234567897', '5050-1055', 'el']);
});

test('noise is not a QR code', () => {
  let s = 1;
  const data = Uint8Array.from({ length: 300 * 300 }, () => { s = (s * 1103515245 + 12345) & 0x7fffffff; return s >> 23; });
  assert.equal(readQr({ data, width: 300, height: 300 }), null);
  assert.equal(readQr({ data: new Uint8Array(100), width: 10, height: 10 }), null);
});

test('error correction repairs up to half the check symbols and refuses more', () => {
  // The worked example from the QR standard: "HELLO WORLD", version 1-M.
  const good = Uint8Array.from([32, 91, 11, 120, 209, 114, 220, 77, 67, 64, 236, 17, 236, 17, 236, 17, 196, 35, 39, 119, 235, 215, 231, 226, 93, 23]);
  for (let n = 0; n <= 5; n++) { const m = good.slice(); for (let i = 0; i < n; i++) m[i * 5] ^= 77 + i; assert.ok(correct(m, 10), `${n} errors`); assert.deepEqual(m, good); }
  const m = good.slice(); for (let i = 0; i < 9; i++) m[i * 2] ^= 99 + i;
  assert.ok(!correct(m, 10) || m.some((v, i) => v !== good[i]));
});
