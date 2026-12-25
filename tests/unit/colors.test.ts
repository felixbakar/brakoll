import { test } from 'node:test';
import assert from 'node:assert/strict';
import { CATEGORIES, colorIn, PALETTES, tuned } from '../../src/core/categories.ts';
import { readSettings } from '../../src/core/validate.ts';

const rgb = (h: string) => [1, 3, 5].map((k) => parseInt(h.slice(k, k + 2), 16));
const lum = (c: number[]) => { const [r, g, b] = c.map((v) => v / 255).map((v) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4)); return 0.2126 * r + 0.7152 * g + 0.0722 * b; };
const contrast = (a: number[], b: number[]) => { const [x, y] = [lum(a), lum(b)].sort((m, n) => n - m); return (x + 0.05) / (y + 0.05); };

test('dark text can be read on every bill in every palette', () => {
  const ink = [11, 12, 15];
  for (const [p] of PALETTES) for (const c of [...CATEGORIES.map((x) => x.id), 'egen-1', 'egen-2', 'egen-abc']) {
    const hex = colorIn(c, p); assert.match(hex, /^#[0-9a-f]{6}$/); const bg = rgb(hex), small = ink.map((v, i) => v * 0.76 + bg[i] * 0.24);
    assert.ok(contrast(ink, bg) >= 6, `${p} ${c} ${hex}`); assert.ok(contrast(small, bg) >= 4.5, `${p} ${c} ${hex} small ${contrast(small, bg).toFixed(2)}`);
  }
  assert.equal(tuned('#6ea8ff', 'klar'), '#6ea8ff'); assert.equal(readSettings({}).palette, 'klar'); assert.equal(readSettings({ palette: 'x' }).palette, 'klar'); assert.equal(readSettings({ palette: 'neon' }).palette, 'neon');
});
