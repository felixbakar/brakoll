import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { matchInvoice } from '../../src/core/match-invoice.ts';
import { parseBill, type ParsedBill } from '../../src/core/parse-bill.ts';
import { invoiceText, PdfError, readPdf, toLines } from '../../src/core/pdf.ts';
import { md5 } from '../../src/core/pdf-crypt.ts';
import { readStatement } from '../../src/core/pdf-statement.ts';
import { bill, data, rec, recMap } from './helpers.ts';

const T = '2026-12-25';
const file = (name: string) => new Uint8Array(readFileSync(new URL(`./fixtures/invoice-${name}.pdf`, import.meta.url)));
const read = async (name: string) => { const p = parseBill(invoiceText(await readPdf(file(name))), T); return [p.name, p.category, p.amount, p.due, p.ocr, p.giro]; };

// Invented invoices, made with the programs that make most real ones.
const ENERGY = ['Karlstads Energi', 'el', 74950, '2026-12-28', '1234567897', '5050-1055'];
const WANT: Record<string, unknown[]> = {
  chrome: ENERGY, packed: ENERGY, turned: ENERGY, rc4: ENERGY, aes256: ENERGY,
  aes128: ['Telia', 'internet', 134900, '2026-12-31', '9876543214', '824-3040'],
  libreoffice: ['Karlstads Bostads AB', 'boende', 645000, '2026-12-31', '1234567897', '5050-1055'],
  wkhtml: ['Bergs Fastighets AB', 'boende', 629900, '2026-12-31', '202612344', '5050-1055'],
  reportlab: ['Länsförsäkringar', 'forsakring', 189000, '2027-01-02', '4400112239', '5050-1055'],
  latex: ['Folktandvården', 'halsa', 115000, '2027-01-09', '1234567897', '5050-1055'],
};
for (const [name, want] of Object.entries(WANT)) test(`PDF invoice: ${name}`, async () => assert.deepEqual(await read(name), want));

test('PDF files that cannot be read say why', async () => {
  const code = async (b: Uint8Array) => { try { await readPdf(b); return 'none'; } catch (e) { return (e as PdfError).code; } };
  assert.equal(await code(file('locked')), 'locked');
  assert.equal(await code(new TextEncoder().encode('hello')), 'not-pdf');
  assert.equal(await code(new TextEncoder().encode('%PDF-1.4\n1 0 obj << /Type /Catalog >> endobj')), 'no-text');
  // A file that was cut off or damaged ends in an answer, never in a crash or an endless loop.
  const whole = file('chrome');
  for (let cut = 1100; cut < whole.length; cut += 1700) assert.match(await code(whole.slice(0, cut)), /none|no-text/);
});

test('MD5', () => {
  const hex = (s: string) => [...md5(new TextEncoder().encode(s))].map((x) => x.toString(16).padStart(2, '0')).join('');
  assert.equal(hex(''), 'd41d8cd98f00b204e9800998ecf8427e'); assert.equal(hex('abc'), '900150983cd24fb0d6963f7d28e17f72');
  assert.equal(hex('12345678901234567890123456789012345678901234567890123456789012345678901234567890'), '57edf4a22be3c955ac49da2e2107b67a');
});

test('letters drawn one by one become words', () => {
  const at = (x: number, text: string, y = 0) => ({ x, x2: x + 5, y, size: 10, text });
  assert.deepEqual(toLines([at(5, 'e'), at(0, 'H'), at(10, 'j'), at(18, 'd'), at(23, 'u'), at(60, 'X'), at(0, 'Y', 14)]).map((l) => l.map((c) => c.text)), [['Hej du', 'X'], ['Y']]);
});

test('an invoice finds the bill it belongs to', () => {
  const p = (more: Partial<ParsedBill>): ParsedBill => ({ name: '', category: null, amount: null, due: '2026-12-28', ocr: '', giro: '', unit: 'once', every: 1, found: [], ...more });
  const bills = [bill({ id: 'el', name: 'Elhandel', category: 'el', start: '2026-10-27' }), bill({ id: 'hyra', name: 'Hyra', category: 'boende', start: '2026-10-28', amount: 645000, giro: '5050-1055' }), bill({ id: 'p', name: 'Parkering', category: 'transport', start: '2026-10-28', amount: 25000, giro: '5050-1055' }), bill({ id: 'spo', name: 'Spotify', category: 'streaming', start: '2026-10-05' })];
  const find = (x: Partial<ParsedBill>, recs = recMap(), list = bills) => { const o = matchInvoice(p(x), data({ bills: list }), recs, T); return o && `${o.bill.id} ${o.nominal}`; };
  assert.equal(find({ giro: '5050 1055', amount: 645000 }), 'hyra 2026-12-28'); assert.equal(find({ giro: '5050-1055', amount: 25000 }), 'p 2026-12-28', 'the amount tells two bills to the same account apart');
  assert.equal(find({ name: 'Spotify AB', due: '2027-01-04' }), 'spo 2027-01-05'); assert.equal(find({ name: 'Karlstads Energi', category: 'el', amount: 90000 }), 'el 2026-12-27', 'the only electricity bill');
  assert.equal(find({ name: 'Hyra', giro: '824-3040', amount: 645000 }), null, 'another account number is another company');
  assert.equal(find({ name: 'Karlstads Energi', category: 'el' }, recMap(rec('el', '2026-12-27'))), null, 'already paid'); assert.equal(find({ name: 'Vattenfall', category: 'el' }, recMap(), [...bills, bill({ id: 'el2', name: 'Elnät', category: 'el', start: '2026-10-27' })]), null, 'two electricity bills: ask nothing');
  assert.equal(find({ name: 'Bergs Fastighets AB' }), null);
});

const ROWS = JSON.parse(readFileSync(new URL('./fixtures/statement-rows.json', import.meta.url), 'utf8')) as [string, string, number][];
for (const name of ['newest-first', 'in-and-out', 'card', 'minus-last', 'no-year']) test(`PDF statement: ${name}`, async () => {
  const { rows, balance } = readStatement(await readPdf(new Uint8Array(readFileSync(new URL(`./fixtures/statement-${name}.pdf`, import.meta.url)))));
  const want = ROWS.filter((r) => name !== 'card' || r[2] < 0);
  assert.deepEqual(rows.map((r) => `${r.date} ${r.amount}`).sort(), want.map((r) => `${r[0]} ${r[2]}`).sort(), 'every row, no more and no less');
  assert.ok(rows.every((r) => want.some((w) => w[0] === r.date && r.text.startsWith(w[1]))), 'with the right names');
  assert.deepEqual(balance, name === 'card' || name === 'no-year' ? null : { amount: 1845000 + ROWS.reduce((s, r) => s + r[2], 0), date: ROWS[ROWS.length - 1][0] });
});

test('an invoice is not mistaken for a statement', async () => { for (const n of ['chrome', 'libreoffice', 'wkhtml', 'reportlab', 'latex']) assert.ok(readStatement(await readPdf(file(n))).rows.length < 3, n); });
