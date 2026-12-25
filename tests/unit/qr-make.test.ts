import test from 'node:test';
import assert from 'node:assert/strict';
import { makeQr, qrPath } from '../../src/core/qr-make.ts';
import { decodeMatrix, readQr } from '../../src/core/qr.ts';
import { swishLink } from '../../src/core/swish.ts';

test('every size of code can be read back', () => {
  let seen = new Set<number>();
  for (let n = 1; n < 1500; n += n < 300 ? 13 : 97) { const text = 'https://x.se/' + 'Åä3-'.repeat(n).slice(0, n), qr = makeQr(text); assert.ok(qr, String(n)); assert.equal(decodeMatrix(qr.cells, qr.dim), text, `${n} characters`); seen.add(qr.dim); }
  assert.ok(seen.size > 25); assert.equal(makeQr('x'.repeat(2400)), null, 'too long for any code');
});

test('a Swish code drawn as a picture is read like a photo', () => {
  const link = swishLink('46701740605', 292550, 'Hyra, Städhjälp'), qr = makeQr(link)!, k = 5, w = (qr.dim + 8) * k, data = new Uint8Array(w * w).fill(255);
  for (let y = 0; y < w; y++) for (let x = 0; x < w; x++) { const i = Math.floor(x / k) - 4, j = Math.floor(y / k) - 4; if (i >= 0 && j >= 0 && i < qr.dim && j < qr.dim && qr.cells[j * qr.dim + i]) data[y * w + x] = 0; }
  assert.equal(readQr({ data, width: w, height: w }), link);
  assert.match(qrPath(qr), /^M0 0h7v1h-7z/);
});
