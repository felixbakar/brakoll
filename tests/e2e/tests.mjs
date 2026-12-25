import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const N = '\u00a0';
const txt = async (l) => (await l.innerText()).replaceAll(N, ' ').replace(/\s+/g, ' ').trim();
/** Waits a moment for the text to appear, the way a person would. */
const has = async (l, s) => {
  let t = '';
  for (let i = 0; i < 40; i++) { t = await txt(l); if (t.includes(s)) return; await new Promise((r) => setTimeout(r, 75)); }
  assert.fail(`expected "${s}" in "${t.slice(0, 300)}"`);
};
const go = async (page, route) => { await page.evaluate((r) => { location.hash = '/' + r; }, route); await page.waitForTimeout(60); };
const sheet = (page) => page.locator('dialog[open]').last();
/** The code on the screen as a PNG. Page screenshots add a style in WebKit, which the security policy rightly stops. */
const codeOn = async (page) => Buffer.from(await sheet(page).locator('.qr').evaluate((svg) => {
  const [x, y, w, h] = svg.getAttribute('viewBox').split(' ').map(Number), c = document.createElement('canvas'), g = c.getContext('2d'); c.width = w * 6; c.height = h * 6;
  g.scale(6, 6); g.translate(-x, -y); g.fillStyle = '#fff'; g.fillRect(x, y, w, h); g.fillStyle = '#000'; g.fill(new Path2D(svg.querySelector('path').getAttribute('d')));
  return c.toDataURL('image/png').split(',')[1];
}), 'base64');
const add = async (page, what) => { await page.getByRole('button', { name: 'Lägg till', exact: true }).click(); await sheet(page).locator('.addgrid button', { hasText: what }).first().click(); };
/** Time for the last change to reach the disk, before a reload. */
const saved = (page) => page.waitForTimeout(150);

async function addBill(page, { name, amount, due, method, rule }) {
  await add(page, 'Räkning');
  const s = sheet(page);
  await s.getByLabel('Namn').fill(name);
  await s.getByLabel('Belopp', { exact: true }).fill(amount);
  await s.getByLabel(/förfallodag/).fill(due);
  if (rule) await s.getByLabel('Upprepas').selectOption(rule);
  if (method) await s.getByLabel('Hur betalas den?').selectOption(method);
  await s.getByRole('button', { name: 'Lägg till räkning' }).click();
  await page.waitForSelector('dialog', { state: 'detached' });
  await saved(page);
}
const row = (page, name) => page.locator('main .occ', { hasText: name }).first();
const demo = async (page, url) => { await page.goto(url); await page.getByText('Titta på ett exempel först').click(); await page.waitForSelector('.hero-sum'); };

export const tests = [
  ['a bill can be added, paid, undone and survives a reload', async ({ page, url }) => {
    await page.goto(url);
    await addBill(page, { name: 'Hyra', amount: '6 450', due: '2026-12-31' });
    await has(page.locator('.hero'), 'Kvar att betala 6 450 kr');
    await has(page.locator('.hero'), '0 av 1 betalda');
    await go(page, 'rakningar');
    // 31 December is a bank holiday, so the last safe day is the 30th.
    await has(row(page, 'Hyra'), 'Senast 30 dec');
    await row(page, 'Hyra').getByRole('button', { name: /markera som betald/ }).click();
    await has(page.locator('main'), 'Betalda');
    await page.locator('.toast').getByRole('button', { name: 'Ångra' }).click();
    await has(page.locator('.monthsum'), 'Kvar 6 450 kr');
    await row(page, 'Hyra').getByRole('button', { name: /markera som betald/ }).click();
    await saved(page);
    await saved(page); await page.reload();
    await has(page.locator('.monthsum'), 'Kvar 0 kr');
    await go(page, 'hem');
    await has(page.locator('.hero'), 'Allt är betalt');
    await page.getByRole('button', { name: 'Nästa månad' }).click();
    await has(page.locator('.hero'), 'Kvar att betala 6 450 kr');
  }],

  ['many bills can be set up at once', async ({ page, url }) => {
    await page.goto(url);
    await page.getByRole('button', { name: /Välj dina räkningar/ }).click();
    for (const n of ['Hyra', 'El', 'Netflix', 'Lön', 'Mobil']) await page.getByRole('button', { name: n, exact: true }).click();
    await page.getByLabel('Egen räkning').fill('Förråd'); await page.getByRole('button', { name: 'Lägg till', exact: true }).first().click();
    await page.getByRole('button', { name: 'Fortsätt med 6' }).click();
    await page.getByLabel('Belopp för Hyra').fill('6450'); await page.getByLabel('Belopp för El', { exact: true }).fill('700'); await page.getByLabel('Belopp för Netflix').fill('149'); await page.getByLabel('Belopp för Lön').fill('21 000'); await page.getByLabel('Belopp för Förråd').fill('300');
    await page.getByLabel('Dag för Netflix').selectOption('5');
    await has(page.locator('main'), '1 saknar belopp och läggs inte till. Räkningarna blir 7 599 kr i månaden.');
    await page.getByRole('button', { name: 'Lägg till 5' }).click();
    await has(page.locator('.hero'), 'Kvar att betala 7 450 kr');
    await saved(page); await page.reload(); await go(page, 'rakningar'); await page.getByRole('button', { name: 'Alla', exact: true }).click();
    await has(page.locator('main'), 'Netflix Varje månad, nästa 5 jan');
    await has(page.locator('main'), 'Hyra Varje månad, nästa 31 dec');
  }],

  ['a new price leaves paid months alone', async ({ page, url }) => {
    await page.goto(url);
    await addBill(page, { name: 'Bredband', amount: '349', due: '2026-10-28' });
    await go(page, 'hem');
    await has(page.locator('main'), '2 försenade räkningar');
    for (let i = 0; i < 2; i++) { await page.locator('.section-bad .punch').first().click(); await saved(page); }
    await go(page, 'rakningar');
    await row(page, 'Bredband').locator('.occ-main').click();
    await sheet(page).getByText('Priser och historik').click();
    await page.getByRole('button', { name: 'Ändra', exact: true }).click();
    await has(sheet(page), 'Nästa förfallodag');
    assert.equal(await sheet(page).getByLabel('Nästa förfallodag').inputValue(), '2026-12-28');
    await sheet(page).getByLabel('Belopp', { exact: true }).fill('399');
    await has(sheet(page), 'Det du redan har betalat ändras inte');
    await sheet(page).getByRole('button', { name: 'Spara' }).click();
    await saved(page);
    await saved(page); await page.reload();
    await has(page.locator('main'), 'Nästa räkning');
    await has(page.locator('.section', { hasText: 'Nästa räkning' }), '399 kr');
    const hist = await txt(page.locator('.section', { hasText: 'Historik' }));
    assert.equal(hist.split('349 kr').length - 1, 2);
  }],

  ['a varying amount asks what it became', async ({ page, url }) => {
    await demo(page, url);
    await go(page, 'rakningar');
    await has(row(page, 'Elhandel'), 'ca 630 kr');
    await row(page, 'Elhandel').locator('.punch').click();
    await has(sheet(page), 'Appen gissade på 630 kr');
    assert.equal(await sheet(page).getByLabel('Elhandel').inputValue(), '');
    await has(sheet(page), 'Vad blev beloppet?');
    await sheet(page).getByLabel('Elhandel').fill('812,50');
    await sheet(page).getByRole('button', { name: 'Markera som betald' }).click();
    await has(page.locator('.section', { hasText: 'Betalda' }), 'Elhandel Betald fre 25 dec 812,50 kr');
  }],

  ['a pasted invoice fills in the form', async ({ page, url }) => {
    await page.goto(url);
    await add(page, 'Klistra in');
    await sheet(page).getByLabel('Text från fakturan').fill('Karlstads Energi AB\nAtt betala 749,50 kr\nFörfallodatum 2026-12-30\nBankgiro 5050-1055\nOCR 1234567897');
    await has(sheet(page), 'Karlstads Energi');
    await sheet(page).getByRole('button', { name: 'Fortsätt' }).click();
    const s = sheet(page);
    assert.equal(await s.getByLabel('Belopp', { exact: true }).inputValue(), '749,50');
    assert.equal(await s.getByLabel(/förfallodag/).inputValue(), '2026-12-30');
    assert.equal(await s.getByLabel('Upprepas').inputValue(), 'once:1');
    assert.equal(await s.getByLabel('Kategori').inputValue(), 'el');
    assert.equal(await s.getByLabel('OCR eller referens').inputValue(), '1234567897');
    await s.getByRole('button', { name: 'Lägg till räkning' }).click();
    await go(page, 'rakningar');
    await row(page, 'Karlstads Energi').locator('.occ-main').click();
    await has(sheet(page), 'Bankgiro 5050-1055');
  }],

  ['a photo of an invoice QR code fills in everything', async ({ page, url }) => {
    await page.goto(url);
    await page.getByRole('button', { name: /Skanna faktura/ }).click();
    const c = page.waitForEvent('filechooser');
    await sheet(page).getByRole('button', { name: 'Bild eller PDF' }).click();
    await (await c).setFiles(new URL('./receipt.jpg', import.meta.url).pathname);
    await has(sheet(page), 'Hittade ingen QR-kod');
    const d = page.waitForEvent('filechooser');
    await sheet(page).getByRole('button', { name: 'Bild eller PDF' }).click();
    await (await d).setFiles(new URL('./invoice-qr.jpg', import.meta.url).pathname);
    await has(sheet(page), 'Ny räkning');
    assert.equal(await sheet(page).getByLabel('Namn').inputValue(), 'Karlstads Energi AB');
    assert.equal(await sheet(page).getByLabel('Belopp', { exact: true }).inputValue(), '749,50');
    assert.equal(await sheet(page).getByLabel('OCR eller referens').inputValue(), '1234567897');
  }],

  ['a PDF invoice fills in the form, and next time the bill', async ({ page, url }) => {
    await page.goto(url);
    const pick = async (path) => {
      await add(page, 'Skanna en faktura');
      const c = page.waitForEvent('filechooser'); await sheet(page).getByRole('button', { name: 'Bild eller PDF' }).click();
      await (await c).setFiles(new URL(path, import.meta.url).pathname);
    };
    await pick('../unit/fixtures/invoice-chrome.pdf'); await has(sheet(page), 'Ny räkning');
    assert.equal(await sheet(page).getByLabel('Namn').inputValue(), 'Karlstads Energi'); assert.equal(await sheet(page).getByLabel('Belopp', { exact: true }).inputValue(), '749,50');
    assert.equal(await sheet(page).getByLabel(/förfallodag/).inputValue(), '2026-12-28');
    await sheet(page).getByLabel('Upprepas').selectOption('month:1');
    await sheet(page).getByRole('button', { name: 'Lägg till räkning' }).click(); await page.waitForSelector('dialog', { state: 'detached' });
    await row(page, 'Karlstads Energi').locator('.occ-main').click(); await sheet(page).locator('.photos .pdf').click(); await has(sheet(page).locator('.paper'), 'Elförbrukning 412 kWh 329,60'); await page.keyboard.press('Escape'); await page.keyboard.press('Escape');
    await pick('../unit/fixtures/invoice-aes256.pdf'); await has(sheet(page), 'Hör den till Karlstads Energi?');
    await sheet(page).getByRole('button', { name: 'Ja, fyll i' }).click(); await page.waitForSelector('dialog', { state: 'detached' }); await saved(page);
    assert.equal(await page.locator('main .occ', { hasText: 'Karlstads Energi' }).count(), 1);
    await row(page, 'Karlstads Energi').locator('.occ-main').click(); await sheet(page).locator('.photos .pdf').nth(1).waitFor(); await page.keyboard.press('Escape');
    await pick('../unit/fixtures/invoice-locked.pdf'); await has(sheet(page), 'Filen är låst med lösenord');
  }],

  ['a scanned PDF is read through its QR code', async ({ page, url }) => {
    await page.goto(url); await add(page, 'Skanna en faktura');
    const c = page.waitForEvent('filechooser'); await sheet(page).getByRole('button', { name: 'Bild eller PDF' }).click();
    await (await c).setFiles(new URL('./invoice-scanned.pdf', import.meta.url).pathname);
    await has(sheet(page), 'Ny räkning'); assert.equal(await sheet(page).getByLabel('Belopp', { exact: true }).inputValue(), '749,50');
  }],

  ['a statement as PDF never counts a ticked bill twice', async ({ page, url }) => {
    await page.goto(url);
    await add(page, 'Räkning'); const s = sheet(page);
    await s.getByLabel('Namn').fill('Hyra'); await s.getByLabel('Belopp', { exact: true }).fill('1299'); await s.getByLabel(/förfallodag/).fill('2026-12-08');
    await s.getByRole('button', { name: 'Lägg till räkning' }).click(); await page.waitForSelector('dialog', { state: 'detached' });
    await go(page, 'rakningar'); await row(page, 'Hyra').locator('.punch').click(); await saved(page);
    await add(page, 'Läs in från banken');
    const c = page.waitForEvent('filechooser'); await sheet(page).getByRole('button', { name: 'Välj fil' }).click();
    await (await c).setFiles(new URL('../unit/fixtures/statement-newest-first.pdf', import.meta.url).pathname);
    await has(sheet(page), 'Stämmer det här?'); await has(sheet(page), 'Har du redan'); await has(sheet(page).locator('.occ-same'), 'Hyra');
    await sheet(page).getByRole('button', { name: 'Läs in 84 rader' }).click(); await page.waitForSelector('dialog', { state: 'detached' }); await saved(page);
    await add(page, 'Läs in från banken');
    const d = page.waitForEvent('filechooser'); await sheet(page).getByRole('button', { name: 'Välj fil' }).click();
    await (await d).setFiles(new URL('../unit/fixtures/statement-newest-first.pdf', import.meta.url).pathname);
    await has(sheet(page), 'Allt i filen finns redan i appen');
  }],

  ['a purchase counted twice can be cleaned up', async ({ page, url }) => {
    await page.goto(url);
    const read = async () => { await add(page, 'Läs in från banken'); const c = page.waitForEvent('filechooser'); await sheet(page).getByRole('button', { name: 'Välj fil' }).click(); await (await c).setFiles({ name: 'k.csv', mimeType: 'text/csv', buffer: Buffer.from('Datum;Text;Belopp\n2026-12-20;ESPRESSO HOUSE;-45,00\n2026-12-21;WILLYS;-300,00\n') }); };
    await read(); await sheet(page).getByRole('button', { name: 'Läs in 2 rader' }).click(); await page.waitForSelector('dialog', { state: 'detached' });
    await add(page, 'Utgift'); await sheet(page).getByLabel('Belopp', { exact: true }).fill('45'); await sheet(page).getByLabel('Var eller vad?').fill('Kaffe'); await sheet(page).getByLabel('Datum').fill('2026-12-20');
    await sheet(page).getByRole('button', { name: /^(Spara|Lägg till)/ }).last().click(); await page.waitForSelector('dialog', { state: 'detached' }); await saved(page);
    await go(page, 'mer/utgifter'); await page.getByRole('button', { name: /finnas två gånger/ }).click(); await has(sheet(page), 'samma som Kaffe');
    await sheet(page).getByRole('button', { name: 'Ta bort 1 dubblett' }).click(); await page.waitForSelector('dialog', { state: 'detached' }); await saved(page);
    assert.equal(await page.locator('main .txn').count(), 2); assert.equal(await page.getByRole('button', { name: /finnas två gånger/ }).count(), 0);
    await read(); await has(sheet(page), 'Allt i filen finns redan i appen');
  }],

  ['one bank file sets up salary, bills and balance', async ({ page, url }) => {
    await page.goto(url); await add(page, 'Läs in från banken');
    const c = page.waitForEvent('filechooser'); await sheet(page).getByRole('button', { name: 'Välj fil' }).click();
    const rows = [['12-23', 'LÖN MEJERIET', '21000,00', '15000,00'], ['12-12', 'NETFLIX.COM', '-99,00', '1'], ['12-05', 'GYMMET ÅRJÄNG', '-299,00', '1'], ['11-25', 'LÖN MEJERIET', '21000,00', '1'], ['11-12', 'NETFLIX.COM', '-99,00', '1'], ['11-05', 'GYMMET ÅRJÄNG', '-299,00', '1']];
    await (await c).setFiles({ name: 'k.csv', mimeType: 'text/csv', buffer: Buffer.from('Datum;Text;Belopp;Saldo\n' + rows.map((r) => '2026-' + r.join(';')).join('\n')) });
    await has(sheet(page), 'Uppdatera saldot'); await sheet(page).getByRole('button', { name: 'Lägg till alla 3' }).click(); await saved(page);
    await sheet(page).getByRole('button', { name: 'Klar' }).click(); await page.waitForSelector('dialog', { state: 'detached' }); await saved(page);
    await go(page, 'hem'); await has(page.locator('.hero'), 'Allt är betalt 398 kr'); await has(page.locator('.hero'), '2 av 2 betalda'); await page.reload(); await has(page.locator('.hero'), '2 av 2 betalda');
    await go(page, 'mer/utgifter'); await has(page.locator('main'), 'Inget inlagt än');
    await go(page, 'analys'); await has(page.locator('main'), 'På kontot nu 15 000 kr'); await has(page.locator('main'), 'Lön'); await has(page.locator('main'), 'Gymmet Årjäng');
  }],

  ['the month report and the search', async ({ page, url }) => {
    await demo(page, url); await go(page, 'mer/manadsrapport');
    await has(page.locator('main'), 'Kom in 23 900 kr'); const over = await page.locator('.verdict .hero-sum').innerText();
    await go(page, 'hem'); await has(page.locator('.tear'), over.replace(/\s/g, ' '));
    await go(page, 'mer/manadsrapport'); await page.getByRole('button', { name: 'Förra månaden' }).click(); await has(page.locator('main'), 'Jämfört med oktober');
    await go(page, 'mer'); await page.getByRole('button', { name: 'Sök', exact: true }).click(); await sheet(page).getByRole('searchbox').fill('karlstadsb'); await has(sheet(page), 'mån 14 dec, transport 621 kr');
    await sheet(page).getByRole('searchbox').fill('hyr'); await has(sheet(page), 'Hyra');
  }],

  ['a salary that varies asks what it became', async ({ page, url }) => {
    await page.goto(url); const s = sheet(page), main = page.locator('main'); await add(page, 'Lön');
    await s.getByLabel('Belopp', { exact: true }).fill('24000'); await s.getByLabel(/betalningsdag/).fill('2026-12-25'); await s.getByLabel('Namn').fill('Lön'); await s.getByRole('button', { name: 'Fler val' }).click(); await s.getByRole('switch', { name: /Beloppet varierar/ }).click();
    await s.getByRole('button', { name: 'Lägg till inkomst' }).click(); await page.waitForSelector('dialog', { state: 'detached' }); await go(page, 'hem');
    await main.getByRole('button', { name: /Lön har kommit/ }).click(); await has(s, 'Hur mycket kom in?'); await s.getByRole('textbox', { name: 'Lön' }).fill('26 310'); await s.getByRole('button', { name: 'Spara' }).click();
    await has(page.locator('.toast'), '26 310 kr'); assert.equal(await main.getByText('Skriv vad det blev').count(), 0); await has(main, 'Lönen har kommit. Se planen'); await go(page, 'mer/lonedag'); await has(main, '26 310 kr kommer in');
  }],

  ['a free trial asks before it starts to cost', async ({ page, url, tmp }) => {
    const { readFileSync } = await import('node:fs'), main = page.locator('main'), s = sheet(page);
    await page.goto(url); await go(page, 'mer/abonnemang'); await main.getByRole('button', { name: 'Lägg till en gratisperiod' }).click();
    await s.getByRole('button', { name: 'Lägg till', exact: true }).click(); await has(s, 'Skriv vad det kostar sedan');
    await s.getByLabel('Vad provar du?').fill('Netflix'); await s.getByLabel('Gratis till och med').fill('2026-12-29'); await has(s, 'Börjar kosta ons 30 dec'); await s.getByLabel('Kostar sedan').fill('149');
    const dl = page.waitForEvent('download'); await s.getByRole('button', { name: 'Lägg till', exact: true }).click(); const f = tmp() + '/t.ics'; await (await dl).saveAs(f); assert.match(readFileSync(f, 'utf8'), /DTSTART;VALUE=DATE:20261229/);
    await has(main, 'Gratis just nu'); await has(main, 'Netflix 4 dagar kvar, sedan 149 kr varje månad');
    await go(page, 'hem'); await main.getByRole('button', { name: /Netflix börjar kosta/ }).click(); await has(s, 'Behålla Netflix?'); await has(s, '1 788 kr om året');
    await s.getByRole('button', { name: 'Behåll den' }).click(); await has(page.locator('.toast'), 'Du behåller Netflix'); assert.equal(await main.getByText('börjar kosta').count(), 0);
    await page.locator('.toast').getByRole('button', { name: 'Ångra' }).click(); await main.getByRole('button', { name: /Netflix börjar kosta/ }).click(); await s.getByRole('button', { name: 'Jag har sagt upp den' }).click();
    await go(page, 'mer/abonnemang'); await has(main, 'Inga abonnemang markerade');
  }],

  ['a price that changes later is entered once', async ({ page, url }) => {
    await page.goto(url); const s = sheet(page), main = page.locator('main');
    await addBill(page, { name: 'Hyra', amount: '6450', due: '2026-12-28' }); await go(page, 'rakningar'); await page.getByRole('button', { name: 'Alla', exact: true }).click(); await main.getByText('Hyra', { exact: true }).click();
    await main.getByRole('button', { name: 'Ändra', exact: true }).click(); await s.getByRole('button', { name: /OCR, delning/ }).click(); await s.getByRole('switch', { name: /Priset ändras längre fram/ }).click();
    await s.getByRole('button', { name: 'Spara' }).click(); await has(s, 'Skriv det nya beloppet'); await s.getByLabel('Från och med').fill('2027-02-01'); await s.getByLabel('Nytt belopp').fill('6650'); await s.getByRole('button', { name: 'Spara' }).click();
    await has(main, 'Nytt pris 6 650 kr från'); await saved(page); await page.reload(); await has(main, 'Nytt pris 6 650 kr från');
    await go(page, 'hem'); await page.getByRole('button', { name: 'Nästa månad' }).click(); await has(page.locator('.hero'), '6 450 kr'); await page.getByRole('button', { name: 'Nästa månad' }).click(); await has(page.locator('.hero'), '6 650 kr');
  }],

  ['the keyboard never covers a sheet', async ({ browser, url }) => {
    const ctx = await browser.newContext({ viewport: { width: 390, height: 780 }, locale: 'sv-SE', timezoneId: 'Europe/Stockholm' }), page = await ctx.newPage();
    // A stand-in for the part of the screen a phone leaves visible, since test browsers have no keyboard.
    await page.addInitScript(() => { const v = Object.assign(new EventTarget(), { height: innerHeight, offsetTop: 0, scale: 1 }); Object.defineProperty(window, 'visualViewport', { value: v }); window.keyboard = (h, top = 0) => { v.height = innerHeight - h; v.offsetTop = top; v.dispatchEvent(new Event('resize')); }; });
    await page.goto(url); await add(page, 'Räkning'); const s = sheet(page), box = async (l) => l.boundingBox();
    await s.getByRole('button', { name: /OCR, delning/ }).click();
    for (const top of [0, 120]) for (const name of ['Namn', 'Belopp', 'OCR eller referens', 'Anteckning', 'Namn']) {
      await s.getByLabel(name, { exact: true }).focus(); await page.evaluate((t) => window.keyboard(336, t), top); await page.waitForTimeout(80);
      const seen = [top, top + 780 - 336], field = await box(s.getByLabel(name, { exact: true })), save = await box(s.getByRole('button', { name: 'Lägg till räkning' })), title = await box(s.locator('.sheet-title'));
      for (const b of [field, save, title]) assert.ok(b.y >= seen[0] && b.y + b.height <= seen[1] + 1, `${name} ${top}: ${JSON.stringify(b)}`);
      assert.ok(field.y + field.height <= save.y, `${name} is behind the button`);
    }
    await page.evaluate(() => window.keyboard(0)); assert.ok((await box(s.getByRole('button', { name: 'Lägg till räkning' }))).y > 650); await ctx.close();
  }],

  ['colour means left to pay, and leaves when a bill is paid', async ({ browser, url }) => {
    const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, locale: 'sv-SE', timezoneId: 'Europe/Stockholm', reducedMotion: 'no-preference' }), page = await ctx.newPage(); await page.clock.setFixedTime(new Date('2026-12-25T09:30:00+01:00'));
    await page.goto(url); await addBill(page, { name: 'Hyra', amount: '6450', due: '2026-12-28' }); await addBill(page, { name: 'Bredband', amount: '399', due: '2026-12-28' }); await go(page, 'hem');
    const color = (l) => l.evaluate((e) => getComputedStyle(e).backgroundColor), strip = page.locator('.strip .stub'), main = page.locator('main');
    assert.equal(await main.locator('.ticket').count(), 2); assert.equal(await color(main.locator('.ticket', { hasText: 'Hyra' })), 'rgb(110, 168, 255)'); assert.equal(await strip.count(), 2);
    const wide = await strip.evaluateAll((l) => l.map((e) => e.getBoundingClientRect().width)); assert.ok(Math.max(...wide) > 2 * Math.min(...wide));
    await main.getByRole('button', { name: 'Hyra, markera som betald' }).click(); await main.locator('.ticket').nth(1).waitFor({ state: 'detached' });
    await has(main, 'Betalda'); assert.equal(await main.locator('.occ-paid', { hasText: 'Hyra' }).count(), 1); assert.equal(await main.locator('.strip .stub-paid').count(), 1); assert.notEqual(await color(main.locator('.strip .stub-paid')), 'rgb(110, 168, 255)');
    await main.locator('.strip .stub-paid').click(); await has(sheet(page).locator('.stubcard-paid .pill'), 'Betald fre 25 dec'); await ctx.close();
  }],

  ['the colours of the bills can be changed', async ({ page, url }) => {
    await demo(page, url); const bg = () => page.locator('.ticket', { hasText: 'Hyra' }).first().evaluate((e) => getComputedStyle(e).backgroundColor), before = await bg();
    await go(page, 'mer/installningar'); await page.getByRole('button', { name: 'Pastell' }).click(); assert.equal(await page.getByRole('button', { name: 'Pastell' }).getAttribute('aria-pressed'), 'true');
    await go(page, 'hem'); const after = await bg(); assert.notEqual(after, before); await saved(page); await page.reload(); await page.waitForSelector('.ticket'); assert.equal(await bg(), after);
  }],

  ['the search answers questions', async ({ page, url }) => {
    await demo(page, url); await page.getByRole('button', { name: 'Sök', exact: true }).click();
    const s = sheet(page), box = s.getByRole('searchbox'), answer = s.locator('.answer');
    await s.getByRole('button', { name: 'Mat förra månaden' }).click(); await has(answer, 'Mat i november 2 649 kr 8 köp');
    await box.fill('mat'); await has(answer, '60 köp, i snitt'); await s.locator('.col').nth(4).click(); assert.equal(await box.inputValue(), 'mat september 2026'); await has(answer, 'Mat i september');
    await box.fill('obetalda'); await has(answer, '10 räkningar'); for (const n of ['Hyra', 'Elhandel', 'Bredband']) { const r = s.locator('.occ-main', { hasText: n }).first(), t = await r.locator('.occ-text').boundingBox(), k = await r.locator('.occ-sum').boundingBox(); assert.ok(k.y < t.y + t.height, `${n} is on two lines`); } await s.getByRole('button', { name: /Tandläkare, markera som betald/ }).click(); await has(answer, '9 räkningar');
    await box.fill('när betalade jag hyran'); await has(answer, 'Senast betald fre 27 nov');
    await box.fill('wilys'); await has(s, 'Visar träffar för ”willys”.'); await box.fill('hyra 2025'); await s.getByRole('button', { name: 'Sök på ”hyra” utan tid' }).click(); await has(answer, '7 räkningar, i snitt 3 225 kr per månad');
    await box.fill('mörkt'); await s.getByRole('button', { name: 'Inställningar' }).click(); await has(page.locator('main'), 'Utseende');
  }],

  ['Swish opens with everything filled in', async ({ page, url }) => {
    await page.goto(url); await add(page, 'Räkning'); const s = sheet(page);
    await s.getByLabel('Namn').fill('Städhjälp'); await s.getByLabel('Belopp', { exact: true }).fill('600'); await s.getByLabel(/förfallodag/).fill('2026-12-28');
    await s.getByLabel('Hur betalas den?').selectOption('swish'); await s.getByRole('button', { name: /OCR, delning/ }).click(); await s.getByLabel('Swish-nummer').fill('070 174 06 05');
    await s.getByRole('button', { name: 'Lägg till räkning' }).click(); await page.waitForSelector('dialog', { state: 'detached' });
    await row(page, 'Städhjälp').locator('.occ-main').click();
    assert.equal(await sheet(page).getByRole('link', { name: 'Öppna Swish' }).getAttribute('href'), 'https://app.swish.nu/1/p/sw/?sw=46701740605&amt=600.00&msg=St%C3%A4dhj%C3%A4lp&edit=amt,msg');
    await has(sheet(page), 'Swish-nummer 070-174 06 05');
  }],

  ['a Swish code on the screen can be scanned', async ({ page, url }) => {
    await demo(page, url); await go(page, 'mer/delat'); await page.getByRole('button', { name: 'Be om 2 925 kr med Swish' }).click(); await sheet(page).locator('.qr').waitFor(); await page.waitForTimeout(400);
    const { readQr, toGray } = await import('../../src/core/qr.ts'), png = (await codeOn(page)).toString('base64');
    const { w, h, px } = await page.evaluate(async (b64) => { const i = new Image(); i.src = 'data:image/png;base64,' + b64; await i.decode(); const c = document.createElement('canvas'); c.width = i.width; c.height = i.height; const g = c.getContext('2d'); g.drawImage(i, 0, 0); return { w: i.width, h: i.height, px: Array.from(g.getImageData(0, 0, i.width, i.height).data) }; }, png);
    assert.equal(readQr(toGray(Uint8ClampedArray.from(px), w, h)), 'https://app.swish.nu/1/p/sw/?sw=46701740606&amt=2925.00&msg=Hyra%2C%20St%C3%A4dhj%C3%A4lp&edit=amt,msg');
  }],

  ['several purchases from one line, and a budget from them', async ({ page, url }) => {
    await page.goto(url); await add(page, 'Flera köp');
    await sheet(page).getByLabel('Vad har du köpt?').fill('i går willys 245 och espresso house 45,50\nskor 899 den 20 nov'); await has(sheet(page), 'Willys tors 24 dec, mat 245 kr'); await has(sheet(page), 'Skor fre 20 nov, kläder 899 kr');
    await sheet(page).getByRole('button', { name: 'Lägg till 3 köp' }).click(); await page.waitForSelector('dialog', { state: 'detached' }); await saved(page);
    await go(page, 'mer/budget'); await page.getByRole('button', { name: 'Föreslå gränser åt mig' }).click(); await has(sheet(page), 'Brukar bli 899 kr');
    await sheet(page).getByRole('button', { name: 'Använd 1 gräns' }).click(); await page.waitForSelector('dialog', { state: 'detached' }); await has(page.locator('.gaugecard'), '0 kr av 850 kr');
  }],

  ['the payday plan', async ({ page, url }) => {
    await demo(page, url); await page.getByRole('button', { name: /Lönen har kommit/ }).click();
    await has(page.locator('main'), 'Lönen kom ons 23 dec och ska räcka till sön 24 jan'); await has(page.locator('.steps'), '800 kr till Buffert');
    await page.locator('.steps .punch').click(); await has(page.locator('.steps'), 'Klart!'); await saved(page); await go(page, 'mer/sparmal'); await has(page.locator('main'), 'Buffert');
  }],

  ['a bill can be paid in parts', async ({ page, url }) => {
    await demo(page, url);
    await row(page, 'Hyra').locator('.occ-main').click();
    await sheet(page).getByRole('button', { name: 'Betala en del' }).click();
    await sheet(page).getByLabel('Hur mycket betalade du?').fill('2000'); await has(sheet(page), 'Sedan är 4 450 kr kvar');
    await sheet(page).getByRole('button', { name: 'Spara' }).click();
    await has(sheet(page), 'Kvar att betala'); await has(sheet(page).locator('.cell-hero'), '4 450 kr'); await has(sheet(page), '2 000 kr av 6 450 kr');
    await page.keyboard.press('Escape'); await has(row(page, 'Hyra'), 'kvar av 6 450 kr'); assert.match(await page.locator('.strip .stub[aria-label^="Hyra"]').getAttribute('style'), /--part: 31%/);
    await row(page, 'Hyra').locator('.occ-main').click(); await sheet(page).getByRole('button', { name: 'Betala en del' }).click();
    await sheet(page).getByLabel('Hur mycket betalade du?').fill('4450'); await has(sheet(page), 'Då är hela räkningen betald');
    await sheet(page).getByRole('button', { name: 'Betald helt' }).click(); await has(sheet(page).locator('.pill'), 'Betald'); await has(sheet(page).locator('.cell-hero'), '6 450 kr');
  }],

  ['the payment round takes the bills one by one', async ({ page, url }) => {
    await demo(page, url);
    await page.getByRole('button', { name: 'Betala 5' }).click();
    await has(sheet(page), 'Räkning 1 av 5'); await has(sheet(page), 'Tandläkare');
    await sheet(page).getByRole('button', { name: 'Betald' }).click();
    await has(sheet(page), 'Elhandel');
    await sheet(page).getByLabel('Vad står det på fakturan?').fill('700');
    await has(sheet(page).locator('.slip'), 'Belopp 700 kr');
    await sheet(page).getByRole('button', { name: 'Betald' }).click();
    await has(sheet(page), 'Hyra');
    await sheet(page).getByRole('button', { name: 'Hoppa till nästa' }).click();
    await has(sheet(page), 'Bredband');
    await sheet(page).getByRole('button', { name: 'Betald' }).click();
    await has(sheet(page), 'Betalas till Sam');
    await sheet(page).getByRole('button', { name: 'Betald' }).click();
    await has(sheet(page), 'Du betalade 4 räkningar på 2 549 kr');
    await sheet(page).getByRole('button', { name: 'Stäng' }).last().click();
    await has(page.locator('main'), 'Hyra');
    await has(page.locator('.hero'), '8 av 10 betalda');
  }],

  ['the form explains what is missing and never loses text by accident', async ({ page, url }) => {
    await page.goto(url);
    await add(page, 'Räkning');
    await sheet(page).getByRole('button', { name: 'Lägg till räkning' }).click();
    await has(sheet(page), 'Skriv vad räkningen heter');
    await has(sheet(page), 'Välj ett datum');
    await sheet(page).getByLabel('Namn').fill('Netflix');
    assert.equal(await sheet(page).getByLabel('Kategori').inputValue(), 'streaming');
    await sheet(page).getByRole('button', { name: 'Stäng' }).click();
    await has(sheet(page), 'Kasta ändringarna?');
    await sheet(page).getByRole('button', { name: 'Avbryt' }).click();
    assert.equal(await sheet(page).getByLabel('Namn').inputValue(), 'Netflix');
    await sheet(page).getByRole('button', { name: 'Stäng' }).click();
    await sheet(page).getByRole('button', { name: 'Kasta' }).click();
    assert.equal(await page.locator('dialog').count(), 0);
  }],

  ['direct debits settle themselves on the bank day', async ({ page, url }) => {
    await page.goto(url);
    await addBill(page, { name: 'Elnät', amount: '285', due: '2026-12-27', method: 'autogiro' });
    await has(page.locator('main'), 'Dras av sig själv');
    await has(row(page, 'Elnät'), 'Dras mån 28 dec');
    await page.clock.setFixedTime(new Date('2026-12-27T12:00:00+01:00'));
    await saved(page); await page.reload();
    await has(page.locator('.hero'), '0 av 1 betalda');
    await page.clock.setFixedTime(new Date('2026-12-28T12:00:00+01:00'));
    await saved(page); await page.reload();
    await has(page.locator('.hero'), 'Allt är betalt');
    await go(page, 'rakningar');
    await has(row(page, 'Elnät'), 'Drogs mån 28 dec');
    // "No, it was not": that answer has to survive a restart.
    await row(page, 'Elnät').locator('.punch').click(); await saved(page);
    await saved(page); await page.reload(); await has(page.locator('.monthsum'), 'Kvar 285 kr');
  }],

  ['a varying direct debit asks for the real amount afterwards', async ({ page, url }) => {
    await page.goto(url);
    await add(page, 'Räkning');
    const s = sheet(page);
    await s.getByLabel('Namn').fill('Elnät'); await s.getByLabel('Belopp', { exact: true }).fill('300'); await s.getByLabel(/förfallodag/).fill('2026-12-22'); await s.getByLabel('Hur betalas den?').selectOption('autogiro');
    await s.getByText('OCR, delning och fler val').click(); await s.getByLabel(/Beloppet varierar/).check();
    await s.getByRole('button', { name: 'Lägg till räkning' }).click();
    await has(page.locator('main'), 'Vad drogs för Elnät?');
    await page.getByText('Vad drogs för Elnät?').click();
    await page.locator('.section', { hasText: 'Historik' }).locator('.occ-main').first().click();
    await has(sheet(page), 'Belopp, ungefär ca 300 kr');
    await sheet(page).getByRole('button', { name: 'Skriv rätt belopp' }).click();
    await sheet(page).getByLabel('Belopp', { exact: true }).fill('287,50');
    await sheet(page).getByRole('button', { name: 'Spara' }).click();
    await has(sheet(page), 'Belopp 287,50 kr');
    await page.keyboard.press('Escape'); await go(page, 'hem');
    assert.equal(await page.getByText('Vad drogs för Elnät?').count(), 0);
  }],

  ['a bank file ticks off bills and adds purchases once', async ({ page, url, tmp, write }) => {
    await page.goto(url);
    await addBill(page, { name: 'Karlstads Bostads', amount: '6450', due: '2026-12-20' });
    const file = tmp() + '/bank.csv';
    write(file, 'Bokföringsdatum;Beskrivning;Belopp\n2026-12-18;KARLSTADS BOSTADS AB;-6450,00\n2026-12-19;ICA MAXI KARLSTAD;-412,50\n2026-12-23;LÖN;21000,00\n2026-10-05;SPOTIFY AB;-119\n2026-11-05;SPOTIFY AB;-119\n2026-12-05;SPOTIFY AB;-119');
    const read = async () => {
      await add(page, 'Läs in från banken');
      const chooser = page.waitForEvent('filechooser');
      await sheet(page).getByRole('button', { name: 'Välj fil' }).click();
      await (await chooser).setFiles(file);
      await page.waitForTimeout(200);
    };
    await read();
    await has(sheet(page), '1 räkning hittades');
    await has(sheet(page), 'Ser ut som räkningar');
    await sheet(page).getByRole('button', { name: 'Läs in 6 rader' }).click();
    await saved(page);
    await has(page.locator('.hero'), 'Allt är betalt');
    await go(page, 'mer/utgifter');
    await has(page.locator('main'), 'Ica Maxi Karlstad lör 19 dec, mat 412,50 kr');
    await read();
    await has(sheet(page), 'Allt i filen finns redan i appen');
    await sheet(page).getByRole('button', { name: /^Spotify/ }).click(); await saved(page);
    assert.equal(await sheet(page).getByText('Ser ut som räkningar').count(), 0);
    await page.keyboard.press('Escape');
    if (await page.locator('dialog[open]').count()) await sheet(page).getByRole('button', { name: /Stäng|Släng|Lämna/ }).last().click();
    await go(page, 'mer/abonnemang'); await has(page.locator('main'), 'Spotify 119 kr varje månad');
  }],

  ['reminders are put in the calendar once, and only new ones after that', async ({ page, url, tmp }) => {
    const { readFileSync } = await import('node:fs');
    await page.goto(url); await addBill(page, { name: 'Hyra', amount: '6450', due: '2026-12-31' }); await go(page, 'mer/paminnelser');
    const main = page.locator('main'), save = async (name) => { const dl = page.waitForEvent('download'); await main.getByRole('button', { name }).click(); const f = tmp() + '/r.ics'; await (await dl).saveAs(f); return readFileSync(f, 'utf8').replace(/\r\n /g, ''); };
    await main.getByRole('button', { name: 'Välj tre dagar före' }).click();
    const first = await save('Lägg 1 räkning i kalendern');
    assert.match(first, /DTSTART;VALUE=DATE:20261231/); assert.match(first, /RRULE:FREQ=MONTHLY;INTERVAL=1;BYMONTHDAY=28,29,30,31;BYSETPOS=-1/); assert.match(first, /TRIGGER:-P2DT15H/);
    await has(main, 'Räkningen har lagts i kalendern');
    await go(page, 'hem'); await addBill(page, { name: 'Netflix', amount: '149', due: '2027-01-05' }); await go(page, 'mer'); await has(main, '1 att uppdatera'); await go(page, 'mer/paminnelser');
    const second = await save('Lägg 1 ny räkning i kalendern'); assert.match(second, /Betala Netflix/); assert.doesNotMatch(second, /Hyra/);
    await has(main, 'Alla 2 räkningar har lagts i kalendern'); await saved(page); await page.reload(); await has(main, 'Alla 2 räkningar har lagts i kalendern');
    await go(page, 'rakningar'); await page.getByRole('button', { name: 'Alla', exact: true }).click(); await main.getByText('Hyra', { exact: true }).click(); await main.getByRole('button', { name: 'Pausa', exact: true }).click();
    await go(page, 'mer/paminnelser'); await has(main, 'Hyra (pausad). Ta bort den i kalendern först.'); await main.getByRole('button', { name: 'Jag har tagit bort den' }).click();
    await has(main, 'Räkningen har lagts i kalendern'); assert.equal(await main.getByText('Stämmer inte längre').count(), 0);
  }],

  ['the backup restores everything on a new phone', async ({ page, browser, url, tmp }) => {
    await page.goto(url);
    await addBill(page, { name: 'Hyra', amount: '6450', due: '2026-12-31' });
    await go(page, 'mer/backup');
    await page.getByRole('button', { name: 'Spara backup' }).click();
    await sheet(page).getByRole('button', { name: 'Med lösenord' }).click();
    await sheet(page).getByLabel('Välj ett lösenord').fill('kaktus');
    await sheet(page).getByRole('button', { name: 'Skapa backup' }).click();
    const dl = page.waitForEvent('download');
    await sheet(page).getByRole('button', { name: 'Spara filen' }).click();
    const file = tmp() + '/backup.json';
    await (await dl).saveAs(file);
    await has(page.locator('main'), 'Senaste backup');

    const other = await browser.newContext({ locale: 'sv-SE', timezoneId: 'Europe/Stockholm' });
    const p = await other.newPage();
    await p.clock.setFixedTime(new Date('2026-12-26T09:30:00+01:00'));
    await p.goto(url);
    const restore = async (open) => { await open(); const c = p.waitForEvent('filechooser'); await sheet(p).getByRole('button', { name: 'Välj fil' }).click(); await (await c).setFiles(file); };
    await restore(() => p.getByText('Läs in en backup').click());
    await sheet(p).getByLabel('Filens lösenord').fill('fel');
    await sheet(p).getByRole('button', { name: 'Öppna' }).click();
    await has(sheet(p), 'Fel lösenord');
    await sheet(p).getByLabel('Filens lösenord').fill('kaktus');
    await sheet(p).getByRole('button', { name: 'Öppna' }).click();
    await has(sheet(p), 'med 1 räkning, 0 utgifter');
    await sheet(p).getByRole('button', { name: 'Läs in', exact: true }).click();
    await has(p.locator('.hero'), 'Kvar att betala 6 450 kr');
    await p.reload();
    await has(p.locator('.hero'), 'Kvar att betala 6 450 kr');
    // Merging keeps what is only here.
    await addBill(p, { name: 'Mobil', amount: '195', due: '2026-12-30' });
    await go(p, 'mer/backup');
    await restore(() => p.getByRole('button', { name: 'Läs in backup' }).click());
    await sheet(p).getByLabel('Filens lösenord').fill('kaktus');
    await sheet(p).getByRole('button', { name: 'Öppna' }).click();
    await sheet(p).getByRole('button', { name: 'Slå ihop' }).click();
    await go(p, 'hem');
    await has(p.locator('.hero'), 'Kvar att betala 6 645 kr');
    await other.close();
  }],

  ['a broken or foreign backup changes nothing', async ({ page, url, tmp, write }) => {
    await page.goto(url);
    await addBill(page, { name: 'Hyra', amount: '6450', due: '2026-12-31' });
    const d = tmp();
    write(d + '/a.json', 'inte json'); write(d + '/b.json', '{"app":"MonsteraTimeline"}');
    await go(page, 'mer/backup');
    await page.getByRole('button', { name: 'Läs in backup' }).click();
    for (const [f, msg] of [['a', 'inte en backup'], ['b', 'annan app']]) {
      const c = page.waitForEvent('filechooser');
      await sheet(page).getByRole('button', { name: 'Välj fil' }).click();
      await (await c).setFiles(`${d}/${f}.json`);
      await page.waitForTimeout(100);
      await has(sheet(page), msg);
    }
    await saved(page); await page.reload(); await go(page, 'hem');
    await has(page.locator('.hero'), '6 450 kr');
  }],

  ['earlier days can be brought back', async ({ page, url }) => {
    await page.goto(url);
    await addBill(page, { name: 'Hyra', amount: '6450', due: '2026-12-31' });
    await page.clock.setFixedTime(new Date('2026-12-26T09:30:00+01:00'));
    await saved(page); await page.reload(); await page.waitForSelector('.hero-sum'); await page.waitForTimeout(300);
    await go(page, 'rakningar'); await row(page, 'Hyra').locator('.occ-main').click();
    await sheet(page).getByText('Priser och historik').click();
    await page.locator('.actions').getByText('Ta bort').click();
    await sheet(page).getByRole('button', { name: 'Ta bort' }).click(); await saved(page);
    await go(page, 'mer/backup');
    await page.locator('.occs .txn').last().click();
    await sheet(page).getByRole('button', { name: 'Gå tillbaka' }).click();
    await page.waitForTimeout(300);
    await go(page, 'hem');
    await has(page.locator('.hero'), '6 450 kr');
  }],

  ['deleted things wait in the trash', async ({ page, url }) => {
    await demo(page, url);
    await go(page, 'rakning/bredband');
    await page.locator('.actions').getByText('Ta bort').click();
    await sheet(page).getByRole('button', { name: 'Ta bort' }).click(); await saved(page);
    await go(page, 'rakningar');
    assert.equal(await page.locator('.occ', { hasText: 'Bredband' }).count(), 0);
    await go(page, 'mer/papperskorg');
    await page.locator('.txn', { hasText: 'Bredband' }).click(); await saved(page);
    await go(page, 'rakning/bredband');
    await has(page.locator('main'), 'Historik');
  }],

  ['the trash is emptied after ninety days, and only then', async ({ page, url }) => {
    await page.goto(url);
    await addBill(page, { name: 'Gammal', amount: '100', due: '2026-12-31' }); await addBill(page, { name: 'Kvar', amount: '200', due: '2026-12-31' });
    await go(page, 'rakningar'); await row(page, 'Gammal').locator('.occ-main').click(); await sheet(page).getByText('Priser och historik').click();
    await page.locator('.actions').getByText('Ta bort').click(); await sheet(page).getByRole('button', { name: 'Ta bort' }).click(); await saved(page);
    const count = () => page.evaluate(() => new Promise((r) => { const q = indexedDB.open('brakoll'); q.onsuccess = () => { const g = q.result.transaction('bills').objectStore('bills').count(); g.onsuccess = () => { q.result.close(); r(g.result); }; }; }));
    await page.clock.setFixedTime(new Date('2027-03-20T12:00:00+01:00')); await saved(page); await page.reload(); await page.waitForSelector('.page'); await page.waitForTimeout(300); assert.equal(await count(), 2);
    await page.clock.setFixedTime(new Date('2027-03-28T12:00:00+02:00')); await saved(page); await page.reload(); await page.waitForSelector('.page'); await page.waitForTimeout(300); assert.equal(await count(), 1);
    await go(page, 'rakningar'); await page.getByRole('button', { name: 'Alla', exact: true }).click(); await has(page.locator('main'), 'Kvar');
  }],

  ['the example never mixes with real bills', async ({ page, url }) => {
    await page.goto(url);
    await addBill(page, { name: 'Min riktiga', amount: '100', due: '2026-12-31' });
    await go(page, 'mer/installningar');
    await page.getByText('Titta på exemplet').click();
    await page.waitForSelector('.banner');
    assert.equal(await page.getByText('Min riktiga').count(), 0);
    await saved(page); await page.reload(); await has(page.locator('.banner'), 'exempel');
    await page.locator('.banner').getByRole('button', { name: 'Avsluta' }).click();
    await page.waitForSelector('.banner', { state: 'detached' });
    await has(page.locator('.hero'), '0 av 1 betalda');
    await saved(page); await page.reload(); await has(page.locator('.hero'), '100 kr');
  }],

  ['the forecast and "can I afford it"', async ({ page, url }) => {
    await page.goto(url);
    await addBill(page, { name: 'Hyra', amount: '5000', due: '2026-12-28' });
    await add(page, 'Lön');
    await sheet(page).getByLabel('Namn').fill('Lön'); await sheet(page).getByLabel('Belopp', { exact: true }).fill('20000'); await sheet(page).getByLabel(/betalningsdag/).fill('2027-01-25');
    await sheet(page).getByRole('button', { name: 'Lägg till inkomst' }).click(); await saved(page);
    await go(page, 'analys');
    await page.getByRole('button', { name: 'Fyll i saldo' }).click();
    await sheet(page).getByLabel('Saldo just nu').fill('8000');
    await sheet(page).getByRole('button', { name: 'Spara' }).click(); await saved(page);
    await has(page.locator('.tiles'), 'Som lägst 3 000 kr');
    await page.getByLabel('Det kostar').fill('3500');
    await has(page.locator('main'), 'Inte då');
    await page.getByLabel('Köper den').fill('2027-01-26');
    await has(page.locator('main'), 'Ja. Som lägst');
  }],

  ['shared bills are tracked until paid back', async ({ page, url }) => {
    await page.goto(url);
    await add(page, 'Räkning');
    const s = sheet(page);
    await s.getByLabel('Namn').fill('Hyra'); await s.getByLabel('Belopp', { exact: true }).fill('6000'); await s.getByLabel(/förfallodag/).fill('2026-12-28');
    await s.getByText('OCR, delning och fler val').click();
    await s.getByLabel('Delas med någon').check();
    await s.getByLabel('Med vem?').fill('Sam');
    await s.getByRole('button', { name: 'Lägg till räkning' }).click();
    await row(page, 'Hyra').locator('.punch').click(); await saved(page);
    await go(page, 'mer/delat');
    await has(page.locator('.tiles'), 'Att få tillbaka 3 000 kr');
    await page.getByRole('button', { name: 'Allt återbetalt' }).click();
    await has(page.locator('main'), 'Allt är uppgjort');
  }],

  ['what two people owe each other is netted', async ({ page, url }) => {
    await page.goto(url);
    const shared = async (name, amount, payer) => {
      await add(page, 'Räkning');
      const s = sheet(page);
      await s.getByLabel('Namn').fill(name); await s.getByLabel(/^(Belopp|Hela räkningen)$/).fill(amount); await s.getByLabel(/förfallodag/).fill('2026-12-28');
      await s.getByText('OCR, delning och fler val').click(); await s.getByLabel('Delas med någon').check(); await s.getByLabel('Med vem?').fill('Sam');
      if (payer) await s.getByLabel('Vem betalar räkningen?').selectOption('other');
      await s.getByRole('button', { name: 'Lägg till räkning' }).click(); await page.waitForSelector('dialog', { state: 'detached' });
    };
    await shared('Hyra', '6000'); await shared('Elhandel', '1000', true);
    await has(page.locator('.hero'), 'Kvar att betala 6 500 kr');
    await go(page, 'rakningar'); await has(row(page, 'Elhandel'), '500 kr till Sam');
    await row(page, 'Hyra').locator('.punch').click(); await saved(page);
    await go(page, 'mer/delat');
    await has(page.locator('main'), 'Sam ska betala dig 2 500 kr. Då är allt kvittat.');
    await page.getByRole('button', { name: 'Allt uppgjort' }).click();
    await has(page.locator('main'), 'Allt är uppgjort');
    await go(page, 'hem'); await has(page.locator('.hero'), 'Allt är betalt');
  }],

  ['a shared purchase is owed until it is settled', async ({ page, url }) => {
    await page.goto(url); await go(page, 'mer/delat');
    await page.getByRole('button', { name: 'Dela ett köp' }).click();
    const s = sheet(page);
    await s.getByLabel('Belopp', { exact: true }).fill('300'); await s.getByLabel('Med vem?').fill('Sam');
    await s.getByRole('button', { name: /^(Spara|Lägg till)/ }).last().click(); await page.waitForSelector('dialog', { state: 'detached' });
    await has(page.locator('main'), 'Att få tillbaka 150 kr'); await has(page.locator('main .txn').first(), '+150 kr');
    await go(page, 'mer/utgifter'); await has(page.locator('main'), '150 kr');
    await go(page, 'mer/delat'); await page.getByRole('button', { name: 'Allt återbetalt' }).click();
    await has(page.locator('main'), 'Allt är uppgjort'); await saved(page);
    await page.reload(); await has(page.locator('main'), 'Allt är uppgjort');
  }],

  ['a loan shrinks when its bill is paid', async ({ page, url }) => {
    await page.goto(url); await go(page, 'mer/lan');
    await page.getByRole('button', { name: 'Lägg till lån' }).click();
    const s = sheet(page);
    await s.getByLabel('Namn').fill('Billån'); await s.getByLabel('Kvar att betala i dag').fill('5000'); await s.getByLabel('Betalar per månad').fill('1000');
    await s.getByLabel('Vilken räkning betalar lånet?').selectOption('ny'); await s.getByLabel('Nästa betalning').fill('2026-12-28');
    await s.getByRole('button', { name: /^(Spara|Lägg till)/ }).last().click(); await page.waitForSelector('dialog', { state: 'detached' });
    await has(page.locator('main'), 'Kvar totalt 5 000 kr');
    await go(page, 'hem'); await row(page, 'Billån').locator('.punch').click(); await saved(page);
    await go(page, 'mer/lan'); await has(page.locator('main'), 'Kvar totalt 4 000 kr');
  }],

  ['the app starts dark and remembers another choice', async ({ page, url }) => {
    await page.goto(url);
    assert.equal(await page.evaluate(() => document.documentElement.dataset.theme), 'dark');
    await go(page, 'mer/installningar'); await page.getByRole('button', { name: 'Ljust' }).click(); await saved(page); await page.reload(); await page.waitForSelector('main');
    assert.equal(await page.evaluate(() => document.documentElement.dataset.theme), 'light');
  }],

  ['iPhone users are told to use the home screen', async ({ page, url }) => {
    await page.addInitScript(() => Object.defineProperty(navigator, 'userAgent', { value: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X)' }));
    await page.goto(url);
    await has(page.locator('.install'), 'Lägg till på hemskärmen');
    await page.locator('.install').getByRole('button', { name: 'Senare' }).click();
    await saved(page); await page.reload(); await page.waitForSelector('.welcome-title');
    assert.equal(await page.locator('.install').count(), 0);
  }],

  ['bills can be sent to another phone as a link', async ({ page, browser, context, url }) => {
    await demo(page, url);
    await page.evaluate(() => { navigator.share = undefined; window.copied = ''; navigator.clipboard.writeText = async (t) => { window.copied = t; }; });
    await go(page, 'mer/delat');
    await page.getByRole('button', { name: /Skicka dem/ }).click(); await sheet(page).locator('.qr').waitFor(); await page.waitForTimeout(400);
    const picture = await codeOn(page);
    await sheet(page).getByRole('button', { name: 'Skicka länken' }).click(); await page.waitForFunction(() => window.copied);
    const link = await page.evaluate(() => window.copied);
    assert.ok(link.startsWith(url + '#/ta-emot/'), link);
    const other = await browser.newContext({ locale: 'sv-SE', timezoneId: 'Europe/Stockholm' });
    const p = await other.newPage();
    await p.clock.setFixedTime(new Date('2026-12-25T09:30:00+01:00'));
    await p.goto(link);
    await has(p.locator('main'), 'Hyra'); await has(p.locator('main'), 'din del 3 225 kr');
    await p.getByRole('button', { name: 'Lägg till 2 räkningar' }).click();
    await has(p.locator('main'), 'Hyra Senast 28 dec 3 225 kr till den andra');
    // The same link pasted into the app, as from a home screen icon.
    await add(p, 'Klistra in'); await sheet(p).getByLabel('Text från fakturan').fill('Kolla här ' + link);
    await sheet(p).getByRole('button', { name: 'Fortsätt' }).click();
    await has(p.locator('main'), 'Du har redan en med det namnet');
    // Or scanned from the screen of the other phone.
    await go(p, 'hem'); await add(p, 'Skanna en faktura'); const c = p.waitForEvent('filechooser'); await sheet(p).getByRole('button', { name: 'Bild eller PDF' }).click(); await (await c).setFiles({ name: 'screen.png', mimeType: 'image/png', buffer: picture });
    await has(p.locator('main'), 'Du har redan en med det namnet');
    await go(p, 'ta-emot/' + 'A'.repeat(30)); await has(p.locator('main'), 'Länken gick inte att läsa');
    await other.close();
  }],

  ['photos of a bill are kept', async ({ page, url }) => {
    await demo(page, url);
    const file = new URL('./receipt.jpg', import.meta.url).pathname;
    await go(page, 'rakningar'); await row(page, 'Hyra').locator('.occ-main').click();
    const c = page.waitForEvent('filechooser');
    await sheet(page).getByText('Lägg till bild').click();
    await (await c).setFiles(file);
    await sheet(page).locator('.photos img').waitFor();
    await saved(page); await page.reload(); await page.waitForSelector('.page-head'); await row(page, 'Hyra').locator('.occ-main').click();
    await sheet(page).locator('.photos img').waitFor();
    assert.ok(await sheet(page).locator('.photos img').evaluate((i) => i.decode().then(() => i.naturalWidth > 0)));
  }],

  ['receipts keep the picture and warn before the return date', async ({ page, url }) => {
    await page.goto(url);
    await add(page, 'Utgift');
    const s = sheet(page);
    await s.getByLabel('Belopp').fill('1290'); await s.getByLabel('Var eller vad?').fill('Electrokit'); await s.getByLabel('Datum').fill('2026-11-28');
    await s.getByText('Kvitto, öppet köp och garanti').click();
    const c = page.waitForEvent('filechooser');
    await s.getByRole('button', { name: 'Lägg till kvitto' }).click();
    await (await c).setFiles(new URL('./receipt.jpg', import.meta.url).pathname);
    await s.locator('.photos img').waitFor();
    await s.getByText('30 dagars öppet köp').click(); await s.getByText('3 års reklamationsrätt').click();
    assert.equal(await s.getByLabel('Öppet köp till').inputValue(), '2026-12-28'); assert.equal(await s.getByLabel('Garanti till').inputValue(), '2029-11-28');
    await s.getByRole('button', { name: 'Lägg till utgift' }).click();
    await has(page.locator('main'), 'Öppet köp går ut mån 28 dec'); await saved(page);
    await saved(page); await page.reload(); await go(page, 'mer/kvitton');
    await has(page.locator('main'), 'Går att lämna tillbaka Electrokit Öppet köp till mån 28 dec, 3 dagar kvar');
    await page.locator('.txn').first().click(); await sheet(page).locator('.photos img').waitFor();
  }],

  ['the month explains itself and can be swiped', async ({ page, url }) => {
    await demo(page, url);
    const left = (await txt(page.locator('.tear b').first())).replace(' kr', '');
    await page.locator('.tear').click();
    await has(sheet(page), 'Räkningar, din del'); await has(sheet(page).locator('.sumup-total'), left.slice(0, 4));
    await page.keyboard.press('Escape');
    const swipe = (from, to) => page.evaluate(([a, b]) => { const el = document.querySelector('.hero'), t = (x) => [new Touch({ identifier: 1, target: el, clientX: x, clientY: 200 })]; el.dispatchEvent(new TouchEvent('touchstart', { bubbles: true, changedTouches: t(a), touches: t(a) })); el.dispatchEvent(new TouchEvent('touchend', { bubbles: true, changedTouches: t(b) })); }, [from, to]);
    await swipe(300, 120); await has(page.locator('.monthnav'), 'Januari 2027');
    await swipe(120, 300); await swipe(120, 300); await has(page.locator('.monthnav'), 'November');
    await swipe(10, 300); await has(page.locator('.monthnav'), 'November');
  }, { only: 'chromium' }],

  ['subscriptions can be weighed before cancelling', async ({ page, url }) => {
    await demo(page, url); await go(page, 'mer/abonnemang');
    await page.getByRole('button', { name: 'Räkna på att säga upp Filmtjänst' }).click(); await page.getByRole('button', { name: 'Räkna på att säga upp Bredband' }).click();
    await has(page.locator('.note-good'), 'Säger du upp de 2 sparar du 6 576 kr om året, 548 kr i månaden. Tänk på att Bredband har bindningstid.');
  }],

  ['a shop can be moved to another category in one go', async ({ page, url }) => {
    await demo(page, url); await go(page, 'mer/utgifter');
    await page.locator('.txn', { hasText: 'Willys' }).first().click();
    await sheet(page).getByLabel('Kategori').selectOption('hem');
    await has(sheet(page), 'andra köp härifrån');
    await sheet(page).getByRole('button', { name: 'Spara' }).click(); await has(page.locator('.toast'), 'köp har fått ny kategori'); await saved(page);
    await page.reload(); await page.getByLabel('Sök bland utgifter').fill('willys');
    assert.equal(await page.locator('.txn', { hasText: ', mat' }).count(), 0);
    await go(page, 'mer/installningar'); await page.getByText('Det appen har lärt sig').click(); await has(sheet(page), 'willys Hem och växter');
    await page.keyboard.press('Escape'); await add(page, 'Utgift');
    await sheet(page).getByRole('button', { name: 'Karlstadsbuss' }).click();
    assert.equal(await sheet(page).getByLabel('Var eller vad?').inputValue(), 'Karlstadsbuss'); assert.equal(await sheet(page).getByLabel('Kategori').inputValue(), 'transport');
  }],

  ['the code lock keeps others out and lets the owner in', async ({ page, url }) => {
    await page.goto(url);
    await addBill(page, { name: 'Hyra', amount: '6450', due: '2026-12-31' });
    await go(page, 'mer/installningar');
    await page.getByLabel(/Fråga efter kod/).click();
    const pin = async (root, code) => { for (const d of code) await root.getByRole('button', { name: d, exact: true }).click(); await page.waitForTimeout(500); };
    await pin(sheet(page), '1357'); await pin(sheet(page), '1357');
    await page.waitForSelector('dialog', { state: 'detached' });
    await saved(page); await page.reload();
    await has(page.locator('.lock'), 'Skriv din kod');
    assert.equal(await page.getByText('Hyra').count(), 0);
    await pin(page.locator('.lock'), '0000'); await has(page.locator('.lock'), 'Fel kod');
    await pin(page.locator('.lock'), '1357');
    await page.waitForSelector('.page');
  }],

  ['the owner can unlock with a face or a finger, and nobody else', async ({ page, context, url }) => {
    const cdp = await context.newCDPSession(page); await cdp.send('WebAuthn.enable');
    const { authenticatorId } = await cdp.send('WebAuthn.addVirtualAuthenticator', { options: { protocol: 'ctap2', transport: 'internal', hasResidentKey: true, hasUserVerification: true, isUserVerified: true, automaticPresenceSimulation: true } });
    const lock = page.locator('.lock'), pin = async (root) => { for (const d of '1357') await root.getByRole('button', { name: d, exact: true }).click(); await page.waitForTimeout(500); };
    await page.goto(url.replace('127.0.0.1', 'localhost')); await addBill(page, { name: 'Hyra', amount: '6450', due: '2026-12-31' }); await go(page, 'mer/installningar');
    assert.equal(await page.getByLabel(/ansikte eller finger/).count(), 0); await page.getByLabel(/Fråga efter kod/).click(); await pin(sheet(page)); await pin(sheet(page)); await page.waitForSelector('dialog', { state: 'detached' });
    await page.getByLabel(/ansikte eller finger/).click(); await has(page.locator('.toast'), 'Koden fungerar också'); await saved(page);
    // Somebody else holds the phone: the check fails and only the code is left.
    await cdp.send('WebAuthn.setUserVerified', { authenticatorId, isUserVerified: false }); await page.reload(); await has(lock, 'Skriv din kod'); await lock.getByRole('button', { name: /ansikte eller finger/ }).click(); await page.waitForTimeout(700);
    await has(lock, 'Skriv din kod'); assert.equal(await page.getByText('Hyra').count(), 0); await pin(lock); await page.waitForSelector('.page');
    await cdp.send('WebAuthn.setUserVerified', { authenticatorId, isUserVerified: true }); await page.reload(); await page.waitForSelector('.page', { timeout: 5000 });
    // The key is gone from the phone: the code still works.
    await cdp.send('WebAuthn.clearCredentials', { authenticatorId }); await page.reload(); await has(lock, 'Skriv din kod'); await page.waitForTimeout(400); await pin(lock); await page.waitForSelector('.page');
    await go(page, 'mer/installningar'); await page.getByLabel(/ansikte eller finger/).click(); await has(page.locator('.toast'), 'Nu gäller bara koden');
  }, { only: 'chromium' }],

  ['reloading any page works and unknown addresses lead home', async ({ page, url }) => {
    await demo(page, url);
    for (const r of ['rakningar', 'rakning/hyra', 'analys', 'mer/budget', 'mer/installningar']) { await go(page, r); await saved(page); await page.reload(); await page.locator('main h1').first().waitFor({ timeout: 5000 }); }
    await go(page, 'finns-inte'); await has(page.locator('main'), 'Hit leder ingen väg');
    const res = await page.goto(url + 'nagot/annat');
    assert.equal(res.status(), 404);
    await page.waitForURL(url); await page.waitForSelector('.page');
  }, { expect: ['404'] }],

  ['every screen fits a narrow phone and every control has a name', async ({ page, url }) => {
    await demo(page, url);
    for (const r of ['hem', 'kom-igang', 'rakningar', 'rakning/bredband', 'analys', 'mer', 'mer/utgifter', 'mer/kvitton', 'mer/abonnemang', 'mer/budget', 'mer/sparmal', 'mer/lan', 'mer/delat', 'mer/rakningskonto', 'mer/paminnelser', 'mer/backup', 'mer/arskoll', 'mer/manadsrapport', 'mer/lonedag', 'mer/installningar']) {
      await go(page, r);
      const bad = await page.evaluate(() => {
        const out = [];
        if (document.documentElement.scrollWidth > innerWidth) out.push('overflow ' + document.documentElement.scrollWidth);
        for (const b of document.querySelectorAll('button, a, input, select, textarea')) {
          const name = b.getAttribute('aria-label') || b.textContent.trim() || (b.id && document.querySelector(`label[for="${b.id}"]`)?.textContent);
          if (!name) out.push('no name: ' + b.outerHTML.slice(0, 120));
          const q = b.getBoundingClientRect();
          if (q.width && (q.right > innerWidth + 1 || q.left < -1)) out.push('outside: ' + (name || '').slice(0, 40));
        }
        return out;
      });
      assert.deepEqual(bad, [], r);
    }
  }, { width: 320 }],

  ['text is readable against its background', async ({ page, url }) => contrast(page, url, 'Ljust')],
  ['text is readable in dark mode', async ({ page, url }) => contrast(page, url, 'Mörkt')],

  ['everything saved by the first release is still there, untouched', async ({ page, url }) => {
    // Made with version 1.0.0. If this fails, a release would change what is saved in people's phones.
    const saved = JSON.parse(readFileSync(new URL('./first-release.json', import.meta.url), 'utf8'));
    const store = (all) => page.evaluate(async (all) => {
      const d = await new Promise((ok, no) => { const q = indexedDB.open('brakoll'); q.onsuccess = () => ok(q.result); q.onerror = () => no(q.error); }), names = Object.keys(all);
      const t = d.transaction(names, 'readwrite'), out = {};
      for (const k of names) { for (const x of all[k]) t.objectStore(k).put(x); const q = t.objectStore(k).getAll(); q.onsuccess = () => { out[k] = q.result; }; }
      await new Promise((ok) => { t.oncomplete = ok; }); d.close(); return out;
    }, all);
    await page.goto(url); await page.waitForSelector('main');
    await store(saved);
    await page.reload(); await has(page.locator('.hero'), '4 av 9 betalda');
    for (const r of ['rakningar', 'analys', 'mer/budget', 'mer/sparmal', 'mer/lan', 'mer/delat', 'mer/abonnemang', 'mer/utgifter', 'mer/manadsrapport', 'mer/lonedag']) { await go(page, r); await page.waitForSelector('main h1'); }
    await page.reload(); await page.waitForSelector('main h1');
    const now = Object.entries(await store(Object.fromEntries(Object.keys(saved).map((k) => [k, []]))));
    for (const [k, rows] of now) assert.deepEqual(rows.sort((x, y) => (x.id < y.id ? -1 : 1)), saved[k].sort((x, y) => (x.id < y.id ? -1 : 1)), k);
  }],

  ['the year ahead and a termination', async ({ page, url }) => {
    await demo(page, url); await go(page, 'analys'); await page.getByRole('button', { name: 'Månader' }).click(); await page.getByRole('button', { name: 'Framåt' }).click();
    await has(page.locator('main'), 'blir dyrast'); await has(page.locator('main'), 'Extra i');
    await go(page, 'mer/abonnemang'); await page.getByRole('button', { name: 'Räkna på att säga upp Bredband' }).click(); await page.getByRole('button', { name: 'Skriv uppsägning till Bredband' }).click();
    await sheet(page).getByLabel('Ditt namn').fill('Sam Exempel'); await has(sheet(page).locator('.letter'), 'säga upp mitt abonnemang hos Bredband från och med'); await has(sheet(page).locator('.letter'), 'Sam Exempel');
  }],

  ['works offline after the first visit', async ({ page, context, url }) => {
    await page.goto(url);
    await page.evaluate(() => navigator.serviceWorker.ready);
    await page.waitForFunction(() => !!navigator.serviceWorker.controller);
    await addBill(page, { name: 'Hyra', amount: '6450', due: '2030-12-31' });
    await context.setOffline(true);
    await saved(page); await page.reload();
    await page.waitForSelector('.hero');
    await go(page, 'rakningar'); await saved(page); await page.reload();
    await has(page.locator('main'), 'Räkningar');
    await context.setOffline(false);
  }, { sw: true, clock: false, only: 'chromium' }],

  ['a new version updates the app and keeps the data', async ({ page, url, publish, nextVersion }) => {
    await page.goto(url);
    await page.evaluate(() => navigator.serviceWorker.ready);
    await page.waitForFunction(() => !!navigator.serviceWorker.controller);
    await addBill(page, { name: 'Hyra', amount: '6450', due: '2030-12-30' });
    publish(nextVersion());
    await go(page, 'mer/installningar');
    await page.getByText('Leta efter ny version').click(); await page.getByText('Uppdatera nu').waitFor();
    assert.ok(await page.locator('.banner').evaluate((b) => { const r = b.getBoundingClientRect(); return r.top >= 0 && r.bottom < innerHeight; }), 'the update line is on screen');
    await page.getByText('Uppdatera nu').click();
    await page.waitForFunction(() => document.body.innerText.includes('Bra koll 99.0.0'));
    await go(page, 'rakningar'); await page.getByRole('button', { name: 'Alla', exact: true }).click();
    await has(page.locator('main'), 'Hyra');
  }, { sw: true, clock: false, only: 'chromium' }],
];

async function contrast(page, url, theme) {
  await demo(page, url); await go(page, 'mer/installningar'); await page.getByRole('button', { name: theme }).click(); await page.waitForFunction((t) => document.documentElement.dataset.theme === t, theme === 'Ljust' ? 'light' : 'dark');
  const check = () => page.evaluate(() => {
    const ctx = Object.assign(document.createElement('canvas'), { width: 1, height: 1 }).getContext('2d', { willReadFrequently: true });
    const rgb = (c) => { ctx.clearRect(0, 0, 1, 1); ctx.fillStyle = c; ctx.fillRect(0, 0, 1, 1); return [...ctx.getImageData(0, 0, 1, 1).data]; };
    const lum = ([r, g, b]) => { const f = (v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; }; return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b); };
    const over = (c, under) => c.slice(0, 3).map((v, i) => (v * c[3] + under[i] * (255 - c[3])) / 255);
    const css = getComputedStyle(document.documentElement), page = ['--bg', '--glow'].map((v) => rgb(css.getPropertyValue(v)));
    // Every colour that can end up behind the text: see-through layers are mixed, both ends of a gradient count.
    const behind = (e) => {
      if (!e || e === document.body) return page;
      if (e.matches('dialog')) return [rgb(css.getPropertyValue('--sheet'))];
      const cs = getComputedStyle(e), c = rgb(cs.backgroundColor), stops = [...new Set(cs.backgroundImage.match(/(?:rgba?|color|oklab)\([^)]*\)/g) ?? [])].map(rgb);
      let under = c[3] > 250 ? [c] : behind(e.parentElement);
      if (c[3] && c[3] <= 250) under = under.map((u) => over(c, u));
      return stops.length ? stops.flatMap((g) => under.map((u) => over(g, u))) : under;
    };
    const out = new Set();
    const root = [...document.querySelectorAll('dialog[open]')].at(-1) ?? document;
    const walker = document.createTreeWalker(root === document ? document.body : root, NodeFilter.SHOW_TEXT);
    while (walker.nextNode()) {
      const el = walker.currentNode.parentElement;
      if (!walker.currentNode.data.trim() || !el || el.closest('svg, .sr, :disabled, .cal-out') || !el.getClientRects().length) continue;
      const cs = getComputedStyle(el);
      if (cs.visibility === 'hidden') continue;
      const fg = rgb(cs.color), k = Math.min(...behind(el).map((bg) => { const a = lum(fg), b = lum(bg); return (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05); }));
      const px = parseFloat(cs.fontSize), large = px >= 24 || (px >= 18.6 && Number(cs.fontWeight) >= 700);
      if (k < (large ? 3 : 4.5)) out.add(`${k.toFixed(2)} "${walker.currentNode.data.trim().slice(0, 30)}" ${el.className}`);
    }
    return [...out];
  });
  for (const r of ['hem', 'kom-igang', 'rakningar', 'rakning/bredband', 'analys', 'mer', 'mer/abonnemang', 'mer/budget', 'mer/lan', 'mer/delat', 'mer/installningar']) { await go(page, r); assert.deepEqual(await check(), [], r); }
  await go(page, 'rakningar'); await page.getByRole('button', { name: 'Kalender' }).click(); assert.deepEqual(await check(), [], 'calendar');
  await row(page, '').count(); await go(page, 'hem');
  await page.locator('.stub').first().click(); assert.deepEqual(await check(), [], 'slip');
  await page.keyboard.press('Escape'); await add(page, 'Räkning'); await sheet(page).getByRole('button', { name: 'Lägg till räkning' }).click(); assert.deepEqual(await check(), [], 'form');
}
