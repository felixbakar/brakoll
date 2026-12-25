import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';

test('every colour and size that is used is also defined', () => {
  const css = readFileSync('src/styles.css', 'utf8'), ui = readdirSync('src/ui').filter((f) => f.endsWith('.tsx')).map((f) => readFileSync('src/ui/' + f, 'utf8')).join('\n');
  // Set from code: '--c': in a style, or setProperty('--seen').
  const defined = new Set([...`${css}\n${ui}\n${readFileSync('src/ui/keyboard.ts', 'utf8')}`.matchAll(/(--[a-z0-9-]+)['"]?\s*(?::|,\s*`)/g)].map((m) => m[1]));
  const missing = [...new Set([...`${css}\n${ui}`.matchAll(/var\((--[a-z0-9-]+)/g)].map((m) => m[1]))].filter((v) => !defined.has(v));
  assert.deepEqual(missing, []);
});
