#!/usr/bin/env node
// Dependency-free static server for the editor. Binds to this machine only.
//   node tools/serve.mjs [--port 5173]      (or set PORT)
import { createServer } from 'node:http';
import { createReadStream } from 'node:fs';
import { realpath, stat } from 'node:fs/promises';
import { extname, join, resolve, sep } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const ROOT = resolve(fileURLToPath(new URL('..', import.meta.url)));
const TYPES = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8', '.json': 'application/json; charset=utf-8', '.svg': 'image/svg+xml', '.png': 'image/png',
  '.md': 'text/markdown; charset=utf-8', '.txt': 'text/plain; charset=utf-8', '.obj': 'text/plain; charset=utf-8',
};

export async function serve({ port = 5173, root = ROOT } = {}) {
  const base = await realpath(root);
  const server = createServer(async (req, res) => {
    const fail = (code, text) => { res.writeHead(code, { 'content-type': 'text/plain; charset=utf-8' }); res.end(text); };
    try {
      if (req.method !== 'GET' && req.method !== 'HEAD') return fail(405, 'Only GET and HEAD are supported.');
      const path = decodeURIComponent(new URL(req.url, 'http://localhost').pathname);
      if (path === '/') { res.writeHead(302, { location: '/app/' }); return res.end(); }
      if (path.includes('\0') || path.split('/').some((part) => part.startsWith('.'))) return fail(404, 'Not found');
      let file = join(base, path);
      if ((await stat(file)).isDirectory()) {
        if (!path.endsWith('/')) { res.writeHead(302, { location: `${path}/` }); return res.end(); }
        file = join(file, 'index.html');
      }
      file = await realpath(file); // also resolves links, so nothing outside the project is served
      if (!file.startsWith(base + sep)) return fail(404, 'Not found');
      const info = await stat(file);
      res.writeHead(200, { 'content-type': TYPES[extname(file).toLowerCase()] || 'application/octet-stream', 'content-length': info.size, 'cache-control': 'no-cache', 'x-content-type-options': 'nosniff' });
      if (req.method === 'HEAD') return res.end();
      createReadStream(file).on('error', () => res.destroy()).pipe(res);
    } catch (e) { fail(e instanceof URIError ? 400 : 404, e instanceof URIError ? 'Bad address' : 'Not found'); }
  });
  await new Promise((ok, no) => { server.once('error', no); server.listen(port, '127.0.0.1', ok); });
  return { server, port: server.address().port, close: () => new Promise((ok) => { server.closeAllConnections?.(); server.close(ok); }) };
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  const at = process.argv.findIndex((a) => a === '--port' || a.startsWith('--port='));
  const raw = at < 0 ? process.env.PORT || '5173' : process.argv[at].includes('=') ? process.argv[at].split('=')[1] : process.argv[at + 1];
  const port = Number(raw);
  if (!Number.isInteger(port) || port < 0 || port > 65535) { console.error(`Port must be a whole number from 0 to 65535, not "${raw}".`); process.exit(2); }
  serve({ port }).then((s) => console.log(`Leaf Curling Studio: http://127.0.0.1:${s.port}/app/  (Ctrl+C to stop)`), (e) => {
    console.error(e.code === 'EADDRINUSE' ? `Port ${port} is in use. Try: npm start -- --port ${port + 1}` : e.message); process.exit(1);
  });
}
