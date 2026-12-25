// Builds a static site into dist/. Every path is relative, so the app works under any
// repository name. Usage: node build.mjs [--base=name] [--version=1.2.3]
import { build } from 'esbuild';
import { createHash } from 'node:crypto';
import { cpSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';

const arg = (n, d) => process.argv.find((a) => a.startsWith(`--${n}=`))?.split('=')[1] ?? d;
const pkg = JSON.parse(readFileSync('package.json', 'utf8'));
const version = arg('version', pkg.version);
const base = arg('base', (process.env.GITHUB_REPOSITORY ?? 'x/brakoll').split('/')[1]);

rmSync('dist', { recursive: true, force: true });
mkdirSync('dist');
cpSync('public', 'dist', { recursive: true });

const common = { bundle: true, minify: true, target: ['safari16.4', 'chrome110', 'firefox115'], outdir: 'dist', entryNames: '[name]-[hash]', assetNames: '[name]-[hash]', metafile: true, logLevel: 'warning', legalComments: 'none' };
const app = await build({ ...common, entryPoints: { app: 'src/main.tsx' }, format: 'esm', jsx: 'automatic', loader: { '.woff': 'file', '.svg': 'dataurl' }, define: { 'process.env.NODE_ENV': '"production"', __VERSION__: JSON.stringify(version) } });
const theme = await build({ ...common, entryPoints: { theme: 'src/theme.js' }, bundle: false, target: ['es2015'] });
const out = (m, ext) => Object.keys(m.metafile.outputs).find((f) => f.endsWith(ext) && m.metafile.outputs[f].entryPoint || f.endsWith('.css') && ext === '.css').replace('dist/', '');

const html = readFileSync('dist/index.html', 'utf8').replace('__JS__', out(app, '.js')).replace('__CSS__', out(app, '.css')).replace('__THEME__', out(theme, '.js'));
writeFileSync('dist/index.html', html);
writeFileSync('dist/404.html', readFileSync('dist/404.html', 'utf8').replaceAll('__BASE__', base));
writeFileSync('dist/.nojekyll', '');
writeFileSync('dist/version.json', JSON.stringify({ version }) + '\n');

const files = readdirSync('dist').filter((f) => !['404.html', '.nojekyll', 'version.json'].includes(f)).sort();
const hash = createHash('sha256');
for (const f of files) hash.update(f).update(readFileSync('dist/' + f));
const list = ['./', ...files.filter((f) => f !== 'index.html').map((f) => './' + f)];
writeFileSync('dist/sw.js', readFileSync('src/sw.js', 'utf8').replace('__SWVERSION__', `${version}-${hash.digest('hex').slice(0, 10)}`).replace('__FILES__', JSON.stringify(list)));
const kb = (f) => Math.round(readFileSync('dist/' + f).length / 1024) + ' kB';
console.log(`Bra koll ${version}: ${files.map((f) => `${f} ${kb(f)}`).join(', ')}`);
