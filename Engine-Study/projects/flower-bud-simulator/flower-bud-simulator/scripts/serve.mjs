// Static server for the editor. No dependencies, listens on localhost only.
import { createServer } from 'node:http';
import { createReadStream, promises as fs } from 'node:fs';
import { extname, join, normalize, resolve, sep } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = resolve(fileURLToPath(new URL('..', import.meta.url)));
const types = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8', '.json': 'application/json; charset=utf-8', '.png': 'image/png', '.svg': 'image/svg+xml',
  '.md': 'text/plain; charset=utf-8', '.csv': 'text/csv; charset=utf-8',
};

export function startServer({ port = 0, host = '127.0.0.1' } = {}) {
  const server = createServer(async (req, res) => {
    try {
      if (req.method !== 'GET' && req.method !== 'HEAD') { res.writeHead(405).end(); return; }
      let path = decodeURIComponent(new URL(req.url, 'http://localhost').pathname);
      if (path.endsWith('/')) path += 'index.html';
      const file = normalize(join(root, path));
      const inside = file.startsWith(root + sep);
      const hidden = file.slice(root.length).split(sep).some((p) => p.startsWith('.') || p === 'node_modules');
      if (!inside || hidden) { res.writeHead(404).end('Not found'); return; }
      const info = await fs.stat(file);
      if (!info.isFile()) throw Object.assign(new Error('not a file'), { code: 'ENOENT' });
      res.writeHead(200, {
        'content-type': types[extname(file)] ?? 'application/octet-stream',
        'content-length': info.size, 'cache-control': 'no-cache', 'x-content-type-options': 'nosniff',
      });
      if (req.method === 'HEAD') res.end(); else createReadStream(file).on('error', () => res.destroy()).pipe(res);
    } catch (e) {
      if (!res.headersSent) res.writeHead(e.code === 'ENOENT' ? 404 : 400, { 'content-type': 'text/plain' });
      res.end(e.code === 'ENOENT' ? 'Not found' : 'Bad request');
    }
  });
  return new Promise((ok, fail) => {
    server.once('error', fail);
    server.listen(port, host, () => ok({ server, port: server.address().port, url: `http://localhost:${server.address().port}/` }));
  });
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const flag = process.argv.indexOf('--port');
  const wanted = Number(flag > 0 ? process.argv[flag + 1] : process.env.PORT) || 4173;
  let started;
  for (let p = wanted; p < wanted + 20 && !started; p++) {
    started = await startServer({ port: p }).catch((e) => { if (e.code !== 'EADDRINUSE') throw e; });
  }
  if (!started) { console.error(`No free port between ${wanted} and ${wanted + 19}. Try: npm start -- --port 5000`); process.exit(1); }
  console.log(`Flower bud editor: ${started.url}\nPress Ctrl+C to stop.`);
}
