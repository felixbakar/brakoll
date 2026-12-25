// End-to-end tests against the built site. Usage: node tests/e2e/run.mjs [filter]
// BROWSER=webkit runs the engine iPhones use.
import { cpSync, existsSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import * as pw from 'playwright';
import { serve } from './server.mjs';
import { tests } from './tests.mjs';

if (!existsSync('dist/index.html')) throw new Error('Run `npm run build` first');
const engine = process.env.BROWSER ?? 'chromium';
const filter = process.argv[2] ?? '';
const browser = await pw[engine].launch();
let dir = 'dist';
const site = await serve(() => dir);

/** A second build with another version number, to test the update path. */
function nextVersion() {
  const tmp = mkdtempSync(join(tmpdir(), 'brakoll-'));
  execFileSync('node', ['build.mjs', '--version=99.0.0'], { stdio: 'ignore' });
  cpSync('dist', tmp, { recursive: true });
  execFileSync('node', ['build.mjs'], { stdio: 'ignore' });
  return tmp;
}

let failed = 0, passed = 0;
for (const [name, fn, opts = {}] of tests) {
  if (filter && !name.toLowerCase().includes(filter.toLowerCase())) continue;
  if (opts.only && opts.only !== engine) continue;
  const errors = [];
  const context = await browser.newContext({
    viewport: { width: opts.width ?? 390, height: 844 }, hasTouch: true, ...(engine === 'firefox' ? {} : { isMobile: true }), locale: 'sv-SE', timezoneId: 'Europe/Stockholm',
    colorScheme: opts.dark ? 'dark' : 'light', acceptDownloads: true, serviceWorkers: opts.sw ? 'allow' : 'block', reducedMotion: 'reduce',
  });
  const watch = (page) => {
    page.on('pageerror', (e) => errors.push(`page error: ${e.message}`));
    page.on('console', (m) => { if (m.type() === 'error' && !(opts.expect ?? []).some((x) => m.text().includes(x))) errors.push(`console: ${m.text()}`); });
    page.on('request', (r) => { if (!r.url().replace('//localhost:', '//127.0.0.1:').startsWith(site.url) && !/^(blob|data):/.test(r.url())) errors.push(`request outside the app: ${r.url()}`); });
  };
  context.on('page', watch);
  const page = await context.newPage();
  // A fixed "now" makes every date in the tests exact.
  if (opts.clock !== false) await page.clock.setFixedTime(new Date(opts.now ?? '2026-12-25T09:30:00+01:00'));
  dir = 'dist';
  const t0 = Date.now();
  try {
    await fn({ page, context, browser, url: site.url, publish: (d) => { dir = d; }, nextVersion, tmp: () => mkdtempSync(join(tmpdir(), 'brakoll-')), read: (f) => readFileSync(f, 'utf8'), write: writeFileSync });
    if (errors.length) throw new Error(errors.join('\n'));
    passed++; console.log(`ok    ${name} (${Date.now() - t0} ms)`);
  } catch (e) {
    failed++; console.log(`FAIL  ${name}\n${String(e.stack ?? e).split('\n').slice(0, 14).map((l) => '      ' + l).join('\n')}`);
    if (errors.length) console.log('      ' + errors.join('\n      '));
    if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/fail-${name.replace(/\W+/g, '-')}.png` }).catch(() => {});
  }
  await context.close();
}
await browser.close();
site.close();
console.log(`${passed} passed, ${failed} failed (${engine})`);
process.exit(failed ? 1 : 0);
