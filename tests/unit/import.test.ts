import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { parseBill } from '../../src/core/parse-bill.ts';
import { checkOcr, luhnValid, readGiro } from '../../src/core/ocr.ts';
import { billFromRecurring, decodeText, findRecurring, findTwins, historyOf, isDone, makeRows, matchRows, parseCsv, readTable, tidyName } from '../../src/core/bankfile.ts';
import { readXlsx } from '../../src/core/xlsx.ts';
import { guessCategory, guessIncome } from '../../src/core/categories.ts';
import { findDuplicates } from '../../src/core/duplicates.ts';
import { findUnlisted } from '../../src/core/economy.ts';
import { occurrences } from '../../src/core/bills.ts';
import { makeBackup, openBackup, BackupError } from '../../src/core/backup.ts';
import { mergeData, readData } from '../../src/core/validate.ts';
import { toCsv } from '../../src/core/export-csv.ts';
import { findCode, packBills, shareLink, unpackBills } from '../../src/core/share.ts';
import { bill, data, rec, recMap } from './helpers.ts';

const T = '2026-12-25';

test('check digits and giro numbers', () => {
  assert.ok(luhnValid('1234567897')); assert.ok(!luhnValid('1234567890'));
  assert.equal(checkOcr('1234 5678 97'), 'ok'); assert.equal(checkOcr('1234567890'), 'suspicious'); assert.equal(checkOcr('Faktura 12'), 'text'); assert.equal(checkOcr(''), 'empty');
  assert.deepEqual(readGiro('5050-1055'), { kind: 'bankgiro', formatted: '5050-1055', valid: true });
  assert.equal(readGiro('bg 50501055')!.formatted, '5050-1055');
  assert.equal(readGiro('90 20 03-3')!.kind, 'plusgiro');
  assert.equal(readGiro('pg 9020033')!.formatted, '90 20 03-3');
});

test('a full invoice', () => {
  const p = parseBill(`Karlstads Energi AB
Org.nr 556071-6085   Telefon 054-540 71 00
Fakturadatum 2026-12-08
Fakturanummer 88123
Elförbrukning 412 kWh   Pris 95,20 öre
Moms 149,80
Att betala: 749,50 kr
Förfallodatum: 2026-12-30
Bankgiro 5050-1055
OCR-nummer 1234 5678 97`, T);
  assert.equal(p.name, 'Karlstads Energi'); assert.equal(p.category, 'el'); assert.equal(p.amount, 74950); assert.equal(p.due, '2026-12-30');
  assert.equal(p.ocr, '1234567897'); assert.equal(p.giro, '5050-1055');
  assert.equal(p.found.length, 5);
});

test('labels on their own rows, as Live Text gives them', () => {
  const p = parseBill('Telia Sverige AB\nOCR\n1234567897\nBankgiro\n5050-1055\nBelopp att betala\n399,00\nOss tillhanda senast\n31 december 2026', T);
  assert.equal(p.name, 'Telia'); assert.equal(p.amount, 39900); assert.equal(p.due, '2026-12-31'); assert.equal(p.ocr, '1234567897'); assert.equal(p.giro, '5050-1055');
});

test('the machine line on a payment slip', () => {
  const p = parseBill('#  1234567897 #   1249 00 3 >   50501055#41#', T);
  assert.equal(p.amount, 124900); assert.equal(p.ocr, '1234567897'); assert.equal(p.giro, '5050-1055');
});

test('the QR code on an invoice', () => {
  const p = parseBill('{"uqr":1,"tp":1,"nme":"Vattenfall AB","iref":"1234567897","idt":"20261201","ddt":"20270115","due":512.5,"pt":"BG","acc":"5050-1055"}', T);
  assert.deepEqual([p.name, p.amount, p.due, p.ocr, p.giro, p.category], ['Vattenfall AB', 51250, '2027-01-15', '1234567897', '5050-1055', 'el']);
});

test('short notes', () => {
  const a = parseBill('hyra 6 450 kr 31 dec varje månad', T);
  assert.deepEqual([a.name, a.amount, a.due, a.unit, a.every], ['Hyra', 645000, '2026-12-31', 'month', 1]);
  const b = parseBill('Netflix 149 5/1 varje månad', T);
  assert.deepEqual([b.name, b.amount, b.due], ['Netflix', 14900, '2027-01-05']);
  const c = parseBill('tandläkaren 1200', T);
  assert.equal(c.name, 'Tandläkaren'); assert.equal(c.amount, 120000); assert.equal(c.unit, 'once'); assert.equal(c.due, null);
  assert.deepEqual(parseBill('', T).found, []);
});

test('category guesses need whole words', () => {
  assert.equal(guessCategory('Kortköp ICA SUPERMARKET')!.category, 'mat');
  assert.equal(guessCategory('Mediciner'), null); // contains "ica"-like letters, is not ICA
  assert.equal(guessCategory('Elsas blommor'), null);
  assert.equal(guessCategory('Elsas blommor', [{ match: 'elsas blommor', category: 'hem' }])!.category, 'hem');
});

const SWEDBANK = `* Transaktioner Period 2026-11-01 – 2026-12-25\nRadnummer,Clearingnummer,Kontonummer,Produkt,Valuta,Bokföringsdag,Transaktionsdag,Valutadag,Referens,Beskrivning,Belopp,Bokfört saldo
1,1,1,Konto,SEK,2026-12-23,2026-12-22,2026-12-23,ICA,"ICA MAXI, KARLSTAD",-412.50,1000.00
2,1,1,Konto,SEK,2026-12-23,2026-12-22,2026-12-23,ICA,"ICA MAXI, KARLSTAD",-412.50,1000.00
3,1,1,Konto,SEK,2026-12-18,2026-12-18,2026-12-18,KBAB,Karlstads Bostads AB,-6450.00,1412.50`;

test('bank files with different shapes', () => {
  const a = readTable(parseCsv(SWEDBANK));
  assert.equal(a.rows.length, 3);
  assert.deepEqual([a.rows[0].date, a.rows[0].amount, a.rows[0].text], ['2026-12-22', -41250, 'ICA MAXI, KARLSTAD']);
  assert.notEqual(a.rows[0].hash, a.rows[1].hash);
  const b = readTable(parseCsv('Bokföringsdag;Belopp;Avsändare;Mottagare;Namn;Rubrik;Saldo;Valuta\n2026/12/01;-149,00;;;;Netflix;500,00;SEK\nReserverat;-20,00;;;;Något;;SEK'));
  assert.deepEqual([b.rows.length, b.rows[0].text, b.rows[0].amount, b.skipped], [1, 'Netflix', -14900, 1]);
  const c = readTable(parseCsv('2026-12-01;Spotify;-119,00\n2026-12-02;Lön;21 000,00'));
  assert.deepEqual(c.rows.map((r) => [r.text, r.amount]), [['Spotify', -11900], ['Lön', 2100000]]);
  const d = readTable(parseCsv('Datum\tText\tUttag\tInsättning\n2026-12-01\tHyra\t6450,00\t\n2026-12-25\tLön\t\t21000,00'));
  assert.deepEqual(d.rows.map((r) => r.amount), [-645000, 2100000]);
  assert.equal(readTable([['hej', 'du']]).rows.length, 0);
});

test('old Windows encoding', () => {
  assert.equal(decodeText(Uint8Array.from([0x4c, 0xf6, 0x6e])), 'Lön');
  assert.equal(decodeText(new TextEncoder().encode('\ufeffLön')), 'Lön');
});

test('bank rows pair with the right bills', () => {
  const bills = [bill({ id: 'h', name: 'Hyra Karlstads Bostads', start: '2026-12-20', amount: 645000 }), bill({ id: 'e', name: 'Vattenfall', start: '2026-12-20', amount: 70000, variable: true }), bill({ id: 'x', name: 'Något annat', start: '2026-12-02', amount: 41250 })];
  const open = occurrences(bills, recMap(), '2026-12-01', '2026-12-31', T);
  const rows = readTable(parseCsv(SWEDBANK + '\n4,1,1,Konto,SEK,2026-12-19,2026-12-19,2026-12-19,VF,Autogiro VATTENFALL KUNDSERVICE,-812.00,1')).rows;
  const m = matchRows(rows, open);
  assert.deepEqual(m.map((x) => [x.occ.bill.id, x.row.amount]).sort(), [['e', -81200], ['h', -645000]]);
});

test('unknown monthly bills are discovered', () => {
  const rows = readTable(parseCsv('Datum;Text;Belopp\n2026-10-05;NETFLIX.COM;-149\n2026-11-05;NETFLIX.COM;-149\n2026-12-05;NETFLIX.COM;-149\n2026-10-05;ICA;-200\n2026-10-09;ICA;-210\n2026-11-05;ICA;-100')).rows;
  assert.deepEqual(findRecurring(rows, []).map((r) => [r.text, r.day, r.count]), [['NETFLIX.COM', 5, 3]]);
  assert.equal(findRecurring(rows, ['Netflix']).length, 0);
});

test('Excel files', async () => {
  const table = await readXlsx(new Uint8Array(readFileSync(new URL('./fixtures/bank.bin', import.meta.url))));
  const r = readTable(table);
  assert.deepEqual(r.rows.map((x) => [x.date, x.text, x.amount]), [['2026-12-01', 'Netflix & Co', -14900], ['2026-12-23', 'Lön', 2100050]]);
});

test('backups survive a round trip, with and without password', async () => {
  const d = data({ bills: [bill()], recs: [rec('b1', '2026-01-28')], settings: { partner: 'Åsa', lock: { salt: 'x', hash: 'y', length: 4 } } });
  for (const pw of ['', 'hemligt åäö']) {
    const text = await makeBackup(d, [{ id: 'f', name: 'a.jpg', type: 'image/jpeg', base64: 'AAEC' }], pw, new Date(0));
    if (pw) assert.ok(!text.includes('Hyra'));
    const back = await openBackup(text, pw);
    assert.deepEqual(back.data.bills, d.bills); assert.deepEqual(back.data.recs, d.recs); assert.equal(back.files.length, 1);
    assert.equal(back.data.settings.partner, 'Åsa'); assert.equal(back.data.settings.lock, null);
  }
  const locked = await makeBackup(d, [], 'rätt', new Date(0));
  const code = async (p: Promise<unknown>) => { try { await p; return 'none'; } catch (e) { return (e as BackupError).code; } };
  assert.equal(await code(openBackup(locked)), 'needs-password'); assert.equal(await code(openBackup(locked, 'fel')), 'wrong-password');
  assert.equal(await code(openBackup('nej')), 'not-json'); assert.equal(await code(openBackup('{"app":"annat"}')), 'not-ours'); assert.equal(await code(openBackup('{"app":"brakoll","format":99}')), 'too-new');
});

test('damaged data never crashes, unknown fields survive', () => {
  const { data: d, dropped } = readData({ bills: [null, 5, {}, { id: 'a' }, { ...bill(), future: 'x', share: 900 }], recs: [{ id: 'fel', billId: 'b1', nominal: '2026-01-28' }], txns: [{ id: 't', date: '2026-02-31', amount: 1 }], settings: 'nej' });
  assert.equal(dropped, 6); assert.equal(d.bills.length, 1); assert.equal(d.bills[0].share, 100);
  assert.equal((d.bills[0] as unknown as { future: string }).future, 'x'); assert.equal(d.settings.periodDay, 1);
  assert.deepEqual(readData(undefined).data.bills, []);
});

test('merging keeps the latest change of each record', () => {
  const a = data({ bills: [bill({ id: 'x', name: 'Gammal', updatedAt: 1 }), bill({ id: 'y', updatedAt: 9, name: 'Min' })] });
  const b = data({ bills: [bill({ id: 'x', name: 'Ny', updatedAt: 5 }), bill({ id: 'y', updatedAt: 2, deletedAt: 2 }), bill({ id: 'z' })] });
  const m = mergeData(a, b);
  assert.deepEqual(m.data.bills.map((x) => x.name), ['Ny', 'Min', 'Hyra']); assert.equal(m.added, 1); assert.equal(m.updated, 1);
});

test('Excel export is safe to open', () => {
  const d = data({ bills: [bill({ name: '=HYPERLINK("x")', start: '2026-12-01' })] });
  const csv = toCsv(d, occurrences(d.bills, recMap(), '2026-12-01', '2026-12-31', T));
  assert.ok(csv.startsWith('\ufeffDatum;')); assert.ok(csv.includes(`"'=HYPERLINK(""x"")"`)); assert.ok(csv.includes(';-100;'));
});

test('bills travel in a link and the share is turned around', async () => {
  const b = bill({ name: 'Hyra åäö', share: 60, shareWith: 'Sam', giro: '5050-1055', ocr: '1234567897', note: 'hemligt', start: '2026-01-31' });
  const code = await packBills([{ bill: b, next: '2026-12-31' }]);
  const url = shareLink('https://x.se/brakoll/#/mer/delat', code);
  assert.ok(url.startsWith('https://x.se/brakoll/#/ta-emot/')); assert.ok(url.length < 600, String(url.length));
  assert.equal(findCode(`Hej! ${url} Kram`), code);
  const [got] = (await unpackBills(code))!;
  assert.equal(got.payer, 'other');
  assert.equal((await unpackBills(await packBills([{ bill: { ...b, payer: 'other' }, next: '2026-12-31' }])))![0].payer, 'me');
  assert.deepEqual([got.name, got.share, got.shareWith, got.giro, got.note, got.terms[0].start, got.terms[0].amount], ['Hyra åäö', 40, '', '5050-1055', '', '2026-12-31', 100_00]);
  assert.equal(await unpackBills(code.slice(0, -12)), null); assert.equal(await unpackBills('A'.repeat(40)), null); assert.equal(findCode('hyra 100 kr'), null);
});

const OCR = '555123400989'.slice(0, 11) + [...'0123456789'].find((d) => luhnValid('55512340098' + d));
const INVOICES: [string, string, Partial<ReturnType<typeof parseBill>>][] = [
  ['energy', `Vattenfall Kundservice AB\n162 87 Stockholm\nKundnummer 88776655\nFakturanr 7001234567\nFakturadatum 2026-12-10\nPeriod 2026-11-01 - 2026-11-30\nFörbrukning 1 245 kWh\nElenergi 1 102,33\nMoms 25% 275,58\nSumma att betala 1 377,91 kr\nFörfallodag 2026-12-31\nBankgiro 5050-1055\nOCR ${OCR}`, { name: 'Vattenfall', amount: 137791, due: '2026-12-31', ocr: OCR, giro: '5050-1055' }],
  ['values before labels', `Tele2 Sverige AB\n399,00 kr\nAtt betala\n2027-01-04\nFörfallodatum\nBG 5050-1055\nReferens: ${OCR}`, { name: 'Tele2', amount: 39900, due: '2027-01-04', ocr: OCR }],
  ['short date and plusgiro', `Hyresavi januari 2027\nKarlstads Bostads AB\nHyra 6 450:-\nBredband 0,00\nATT BETALA 6 450 kr senast 31/12\nPG 90 20 03-3\nOCR: ${OCR}`, { name: 'Karlstads Bostads AB', amount: 645000, due: '2026-12-31', giro: '90 20 03-3' }],
  ['rounding', `Ellevio\nNätavgift 312,44\nÖresavrundning -0,44\nAtt betala SEK 312,00\nOss tillhanda 2027-01-15\nBankgironr 5050-1055 OCR-nr ${OCR}`, { amount: 31200, due: '2027-01-15', ocr: OCR }],
  ['a message', `Hej Felix! Din faktura från Hallon är klar. Belopp: 129 kr. Betalas senast den 28 december 2026. Använd OCR ${OCR} till bankgiro 5050-1055. Frågor? Ring 0771-22 33 44.`, { name: 'Hallon', amount: 12900, due: '2026-12-28', ocr: OCR }],
  ['only the slip', `Till bankgiro 5050-1055\nBetalningsavsändare\nFelix\n# ${OCR} # 215 50 8 > 50501055#41#`, { amount: 21550, ocr: OCR, giro: '5050-1055' }],
  ['a reminder', `PÅMINNELSE\nTandläkarhuset\nUrsprungligt belopp 850,00\nPåminnelseavgift 60,00\nTotalt att betala 910,00\nNy förfallodag 2027-01-07\nBankgiro 5050-1055\nOCR ${OCR}`, { name: 'Tandläkarhuset', amount: 91000, due: '2027-01-07' }],
  ['headings above values', `Bixia\nFakturanummer Fakturadatum Förfallodatum Att betala\n123456 2026-12-15 2027-01-14 249,00\nBankgiro 5050-1055 OCR ${OCR}`, { name: 'Bixia', amount: 24900, due: '2027-01-14', ocr: OCR }],
  ['a day only', 'gym 349 den 27 varje månad', { name: 'Gym', amount: 34900, due: '2026-12-27', unit: 'month' }],
  ['a word before the date', 'Elräkning 1249,50 sista 2027-01-30', { name: 'Elräkning', amount: 124950, due: '2027-01-30' }],
  ['organisation number', `If Skadeförsäkring\nOrg nr 516401-8102\nPremie per år 1 890 kr\nFörfaller 2027-01-28\nBankgiro 5050-1055\nOCR-nummer:\n${OCR}`, { name: 'If', amount: 189000, due: '2027-01-28', ocr: OCR, every: 12 }],
  ['Swish number', 'Friskis&Svettis\nSwish 123 456 78 90\nAtt betala: 2 295,00\nSenast 2027-01-10', { name: 'Friskis&Svettis', amount: 229500, due: '2027-01-10' }],
];
for (const [name, text, want] of INVOICES) test(`invoice text: ${name}`, () => {
  const got = parseBill(text, T);
  for (const [k, v] of Object.entries(want)) assert.equal(got[k as keyof typeof got], v, k);
});

test('shops on a card statement land in the right category', () => {
  const want: Record<string, string> = {
    'ESPRESSO HOUSE 412 KARLSTAD': 'noje', 'MAX BURGERS AB': 'noje', 'UBER EATS HELP.UBER.COM': 'noje', 'UBER TRIP': 'transport', 'Kortköp 261223 PRESSBYRÅN 1234': 'mat',
    'H&M SE0123': 'klader', 'DOLLARSTORE KARLSTAD': 'hem', 'Kjell & Company 101': 'teknik', 'APOTEA.SE': 'halsa', 'GOOGLE *Google One': 'streaming', 'ST1 VÄLSVIKEN': 'transport',
    'BANK NORWEGIAN': 'lan', 'STADIUM BERGVIK': 'klader', 'ICA SUPERMARKET': 'mat', 'ICA FÖRSÄKRING': 'forsakring', 'AMAZON PRIME SE': 'streaming', 'WAYNE\'S COFFEE': 'noje', 'MUSTI OCH MIRRI': 'husdjur',
  };
  for (const [row, id] of Object.entries(want)) assert.equal(guessCategory(row)?.category, id, row);
  for (const row of ['Swish Max Svensson', 'Överföring 1234', 'Från Bengt', 'Pubertet']) assert.equal(guessCategory(row), null, row);
  assert.equal(guessCategory('Ladda ner appen på Google Play', [], false), null, 'the small print of an invoice says nothing');
});

test('repeated payments become bills', () => {
  assert.equal(tidyName('KORTKÖP 261205 GYMMET ÅRJÄNG AB'), 'Gymmet Årjäng'); assert.equal(tidyName('Autogiro Kattvakten'), 'Kattvakten'); assert.equal(tidyName('1234567'), '1234567');
  const row = (date: string, text: string, amount: number) => ({ date, text, amount: -amount * 100 });
  const rows = [row('2026-10-31', 'SPOTIFY AB', 119), row('2026-11-30', 'SPOTIFY AB', 119), row('2026-10-05', 'KATTVAKTEN', 300), row('2026-11-05', 'KATTVAKTEN', 340), row('2026-06-05', 'GAMMALT GYM', 299), row('2026-07-05', 'GAMMALT GYM', 299)];
  const found = findRecurring(rows, [], T);
  assert.deepEqual(found.map((r) => [r.text, r.varies]), [['KATTVAKTEN', true], ['SPOTIFY AB', false]], 'what stopped in July is not suggested');
  const [cat, music] = found.map((r) => billFromRecurring(r, [], T));
  assert.deepEqual([cat.name, cat.category, cat.method, cat.variable, cat.terms[0].start], ['Kattvakten', 'ovrigt', 'manual', true, '2026-10-05'], 'from the first payment');
  assert.deepEqual(historyOf(found[0], T), { start: '2026-10-05', paid: [{ nominal: '2026-10-05', row: found[0].rows[0] }, { nominal: '2026-11-05', row: found[0].rows[1] }], unknown: ['2026-12-05'] }, 'December is not in the file');
  assert.deepEqual([music.name, music.method, music.autoMark, music.subscription, music.terms[0].start], ['Spotify', 'card', true, true, '2026-10-30']);
});

test('earlier purchases reveal a forgotten subscription', () => {
  const t = (id: string, date: string) => ({ id, createdAt: 0, updatedAt: 0, date, amount: 9900, kind: 'expense' as const, category: 'streaming', text: 'VIAPLAY', hash: id });
  const d = data({ txns: [t('a', '2026-10-12'), t('b', '2026-11-12')] as never });
  assert.deepEqual(findUnlisted(d, T).map((r) => r.count), [2]);
  assert.deepEqual(findUnlisted(d, T, [{ date: '2026-11-12', amount: -9900, text: 'VIAPLAY', hash: 'b' }, { date: '2026-12-12', amount: -9900, text: 'VIAPLAY', hash: 'c' }]).map((r) => r.count), [3], 'the same row is counted once');
  const buys = (text: string, a: number, b: number) => findUnlisted(data({ txns: [{ ...t('a', '2026-10-12'), text, amount: a }, { ...t('b', '2026-11-12'), text, amount: b }] as never }), T).length;
  assert.equal(buys('APOTEKET', 9900, 12100), 0, 'a habit'); assert.equal(buys('APOTEKET', 9900, 9900), 1); assert.equal(buys('KATTVAKTEN', 9900, 12100), 1);
  assert.equal(findUnlisted(data({ ...d, bills: [bill({ name: 'Viaplay' })] }), T).length, 0);
});

test('what is ticked off or typed in already is not counted twice', () => {
  const b = [bill({ id: 'h', name: 'Hyra', start: '2026-12-28', amount: 645000 }), bill({ id: 'n', name: 'Netflix', start: '2026-12-12', amount: 9900 })];
  const recs = recMap(rec('h', '2026-12-28', { amount: 645000, paidOn: '2026-12-22' })), open = occurrences(b, recs, '2026-11-01', '2027-01-20', T);
  const rows = makeRows([{ date: '2026-12-22', amount: -645000, text: 'BOSTADSBOLAGET' }, { date: '2026-12-22', amount: -650000, text: 'BOSTADSBOLAGET' }, { date: '2026-12-12', amount: -9900, text: 'NETFLIX.COM' }]);
  assert.deepEqual(matchRows(rows, open).map((m) => [m.row.amount, m.occ.bill.id, isDone(m.occ)]).sort(), [[-645000, 'h', true], [-9900, 'n', false]]);
  const t = (id: string, date: string, text: string, hash: string | null = null) => ({ id, createdAt: 0, updatedAt: 0, date, amount: 4500, kind: 'expense' as const, category: 'noje', text, hash });
  const file = makeRows([{ date: '2026-12-20', amount: -4500, text: 'ESPRESSO HOUSE' }, { date: '2026-12-21', amount: -4500, text: 'ESPRESSO HOUSE' }, { date: '2026-12-10', amount: -4500, text: 'PRESSBYRÅN' }]);
  const twins = (txns: object[]) => findTwins(file, file, txns as never).map((x) => `${x.row.date} ${x.txn.id}`);
  assert.deepEqual(twins([t('a', '2026-12-20', 'Kaffe')]), ['2026-12-20 a'], 'typed by hand the same day');
  assert.deepEqual(twins([t('a', '2026-12-17', 'Kaffe')]), [], 'another day and another name');
  assert.deepEqual(twins([t('a', '2026-12-20', 'Espresso house 412', 'x')]), ['2026-12-20 a'], 'the same row from another kind of file');
  assert.deepEqual(twins([t('a', '2026-12-20', 'ESPRESSO HOUSE', file[0].hash)]), [], 'a row of this very file is found by its fingerprint instead');
});

test('duplicates from earlier bank files are found', () => {
  const t = (id: string, date: string, text: string, amount: number, hash: string | null) => ({ id, createdAt: 0, updatedAt: 0, date, amount, kind: 'expense' as const, category: 'ovrigt', text, hash });
  const bills = [bill({ id: 'h', name: 'Hyra', start: '2026-10-28', amount: 645000 })], paid = recMap(rec('h', '2026-11-28', { amount: 645000, paidOn: '2026-11-27' }), rec('h', '2026-10-28', { amount: 645000, paidOn: '2026-10-28', txHash: 'z' }));
  const txns = [t('1', '2026-11-27', 'Bostadsbolaget', 645000, 'a'), t('2', '2026-10-28', 'Bostadsbolaget', 645000, 'b'), t('3', '2026-12-20', 'Espresso House', 4500, 'c'), t('4', '2026-12-20', 'Kaffe', 4500, null), t('5', '2026-12-01', 'Espresso House', 4500, 'd'), t('6', '2026-11-27', 'Willys', 645000, 'e')];
  const found = findDuplicates(data({ bills, txns } as never), paid, T);
  assert.deepEqual(found.map((x) => [x.extra.id, x.occ?.nominal ?? x.txn!.id]), [['3', '4'], ['1', '2026-11-28']]);
});

test('the salary is found in the bank file', () => {
  const row = (date: string, text: string, amount: number) => ({ date, text, amount: amount * 100 });
  const found = findRecurring([row('2026-10-23', 'Lön Mejeriet AB', 21000), row('2026-11-25', 'Lön Mejeriet AB', 22400), row('2026-12-23', 'Lön Mejeriet AB', 21800), row('2026-11-01', 'Swish Sam', 200), row('2026-12-01', 'Swish Sam', 200), row('2026-11-20', 'Barnbidrag Försäkringskassan', 650), row('2026-12-18', 'Barnbidrag Försäkringskassan', 650)], [], T);
  assert.deepEqual(found.map((r) => [r.amount, r.day, !!r.income]), [[2180000, 23, true], [65000, 20, true]], 'small sums from friends are not a salary');
  const pay = billFromRecurring(found[0], [], T); assert.deepEqual([pay.kind, pay.name, pay.category, pay.autoMark, pay.variable, pay.terms[0].start], ['income', 'Lön', 'lon', true, true, '2026-10-23']);
  assert.equal(billFromRecurring(found[1], [], T).category, 'bidrag');
  assert.deepEqual(['LÖN', 'Löner december', 'CSN', 'Swish Sam', 'Pension AMF'].map((x) => guessIncome(x)), ['lon', 'lon', 'bidrag', 'annan-inkomst', 'bidrag']);
  const txns = [['a', '2026-11-25'], ['b', '2026-12-23']].map(([id, date]) => ({ id, createdAt: 0, updatedAt: 0, date, amount: 2100000, kind: 'income' as const, category: 'lon', text: 'Lön Nya jobbet', hash: id }));
  assert.equal(findUnlisted(data({ txns } as never), T).length, 1); assert.equal(findUnlisted(data({ txns, bills: [bill({ kind: 'income', name: 'Månadslön', category: 'lon' })] } as never), T).length, 0, 'one salary is enough');
});

test('the balance is read from the newest row, in either direction', () => {
  const of = (body: string) => readTable(parseCsv('Datum;Text;Belopp;Saldo\n' + body)).balance;
  assert.deepEqual(of('2026-12-22;B;-10,00;90,00\n2026-12-22;A;-10,00;100,00\n2026-12-20;Z;-5,00;110,00'), { amount: 9000, date: '2026-12-22' });
  assert.deepEqual(of('2026-12-20;Z;-5,00;110,00\n2026-12-22;A;-10,00;100,00\n2026-12-22;B;-10,00;90,00'), { amount: 9000, date: '2026-12-22' });
  assert.equal(readTable(parseCsv('Datum;Text;Belopp\n2026-12-22;B;-10,00')).balance, null);
});
