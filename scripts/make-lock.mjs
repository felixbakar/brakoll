// Dev helper: derives package-lock.json from an existing lock file that already has the same
// pinned versions, for machines without access to the npm registry.
// Usage: node scripts/make-lock.mjs <path to other package-lock.json>
import { readFileSync, writeFileSync } from 'node:fs';
const src = JSON.parse(readFileSync(process.argv[2], 'utf8')).packages;
const pkg = JSON.parse(readFileSync('package.json', 'utf8'));
const out = { '': { name: pkg.name, version: pkg.version, dependencies: pkg.dependencies, devDependencies: pkg.devDependencies, engines: pkg.engines } };
const visit = (name, dev, optional) => {
  const key = 'node_modules/' + name;
  const e = src[key];
  if (!e) { if (optional) { console.warn('missing optional', name); return; } throw new Error('missing ' + name); }
  if (out[key]) { if (!dev) delete out[key].dev; return; }
  const { version, integrity, cpu, os, libc, bin, engines, license, hasInstallScript, dependencies, optionalDependencies } = e;
  if (!integrity) throw new Error('no integrity for ' + name);
  out[key] = JSON.parse(JSON.stringify({ version, // Always the public registry, wherever the source lock file was made.
    resolved: `https://registry.npmjs.org/${name}/-/${name.split('/').pop()}-${version}.tgz`, integrity, cpu, dev: dev || undefined, license, optional: optional || undefined, os, libc, hasInstallScript, dependencies, bin, engines, optionalDependencies }));
  for (const d of Object.keys(dependencies ?? {})) visit(d, dev, optional);
  for (const d of Object.keys(optionalDependencies ?? {})) visit(d, dev, true);
};
for (const d of Object.keys(pkg.dependencies)) visit(d, false, false);
for (const d of Object.keys(pkg.devDependencies)) visit(d, true, false);
const sorted = Object.fromEntries(Object.entries(out).sort(([a], [b]) => (a < b ? -1 : 1)));
writeFileSync('package-lock.json', JSON.stringify({ name: pkg.name, version: pkg.version, lockfileVersion: 3, requires: true, packages: sorted }, null, 2) + '\n');
console.log(Object.keys(sorted).length, 'packages');
