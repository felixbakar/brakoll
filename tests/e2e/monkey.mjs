// Random taps and typing, looking for crashes. Usage: node tests/e2e/monkey.mjs [taps] [seed]
import * as pw from 'playwright';
import { serve } from './server.mjs';

const taps = Number(process.argv[2] ?? 1000);
let seed = Number(process.argv[3] ?? 1);
const rnd = () => { seed = (seed * 1103515245 + 12345) & 0x7fffffff; return seed / 0x7fffffff; };
const pick = (a) => a[Math.floor(rnd() * a.length)];
const site = await serve(() => 'dist');
const browser = await pw[process.env.BROWSER ?? 'chromium'].launch();
const page = await (await browser.newContext({ viewport: { width: 390, height: 844 }, locale: 'sv-SE', serviceWorkers: 'block', reducedMotion: 'reduce' })).newPage();
const errors = [], trail = [];
page.on('pageerror', (e) => errors.push(e.stack ?? e.message));
page.on('console', (m) => { if (m.type() === 'error' && !/ERR_|404/.test(m.text())) errors.push(m.text()); });
page.on('dialog', (d) => d.dismiss());
page.on('filechooser', () => {});
page.on('popup', (p) => p.close());
await page.goto(site.url);
await page.getByText('Titta på ett exempel först').click();
await page.waitForSelector('.hero-sum');
const TEXT = ['0', '-5', '749,50', '1e9', '99999999999', 'abc', '', '   ', '<b>x</b>', 'Hyra', '12 345', '🙂 åäö', '2026-02-31', '31'];
for (let i = 0; i < taps && !errors.length; i++) {
  const step = await page.evaluate(({ r1, r2, text, date }) => {
    const root = [...document.querySelectorAll('dialog[open]')].at(-1) ?? document;
    const list = [...root.querySelectorAll('button:not(:disabled), input, select, textarea, summary')].filter((e) => e.getClientRects().length && !/Radera allt|Avsluta exempl|Uppdatera|Välj fil|Välj bild|Lägg till bild|Leta efter/.test(e.textContent) && !e.closest('.banner'));
    if (!list.length) return { what: 'nothing' };
    const el = list[Math.floor(r1 * list.length)], what = `${el.tagName} ${(el.getAttribute('aria-label') || el.textContent || el.id || '').trim().slice(0, 40)}`;
    const set = (v) => { const p = el.tagName === 'SELECT' ? HTMLSelectElement : el.tagName === 'TEXTAREA' ? HTMLTextAreaElement : HTMLInputElement; Object.getOwnPropertyDescriptor(p.prototype, 'value').set.call(el, v); el.dispatchEvent(new Event(el.tagName === 'SELECT' ? 'change' : 'input', { bubbles: true })); };
    if (el.tagName === 'SELECT') set(el.options[Math.floor(r2 * el.options.length)].value);
    else if (el.type === 'date') set(date);
    else if (el.tagName === 'TEXTAREA' || (el.tagName === 'INPUT' && el.type !== 'checkbox')) set(text);
    else el.click();
    return { what };
  }, { r1: rnd(), r2: rnd(), text: pick(TEXT), date: pick(['', '2026-12-31', '2024-02-29', '2031-01-31', new Date().toISOString().slice(0, 10)]) });
  trail.push(step.what);
  if (i % 25 === 0) await page.waitForTimeout(20);
  if (await page.locator('text=Något gick fel på den här sidan').count()) errors.push('error screen');
}
await page.waitForTimeout(200);
if (errors.length) { console.log(`FAIL after ${trail.length} taps\n${errors.slice(0, 3).join('\n')}\nlast taps:\n${trail.slice(-12).join('\n')}`); } else console.log(`ok    ${taps} random taps, no errors`);
await browser.close(); site.close();
process.exit(errors.length ? 1 : 0);
