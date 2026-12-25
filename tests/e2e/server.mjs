// Serves dist/ the way GitHub Pages does: under /<repo>/, 404.html for unknown paths, no fallback.
import { createServer } from 'node:http';
import { existsSync, readFileSync, statSync } from 'node:fs';
import { extname, join, normalize } from 'node:path';

const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.png': 'image/png', '.svg': 'image/svg+xml', '.woff': 'font/woff', '.webmanifest': 'application/manifest+json', '.json': 'application/json' };

export function serve(getDir, base = '/brakoll/') {
  return new Promise((resolve) => {
    const server = createServer((req, res) => {
      const path = decodeURIComponent(new URL(req.url, 'http://x').pathname);
      const dir = getDir();
      const send = (code, file) => { res.writeHead(code, { 'content-type': TYPES[extname(file)] ?? 'application/octet-stream', 'cache-control': 'max-age=600' }); res.end(readFileSync(file)); };
      if (path === base.slice(0, -1)) { res.writeHead(301, { location: base }); res.end(); return; }
      const file = join(dir, normalize(path.startsWith(base) ? path.slice(base.length) || 'index.html' : '404.html'));
      if (path.startsWith(base) && file.startsWith(dir) && existsSync(file) && statSync(file).isFile()) send(200, file);
      else send(404, join(dir, '404.html'));
    });
    server.listen(0, '127.0.0.1', () => resolve({ url: `http://127.0.0.1:${server.address().port}${base}`, close: () => server.close() }));
  });
}
