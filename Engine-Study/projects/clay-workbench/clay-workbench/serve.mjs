// Zero-dependency static server for the editor. Usage: node serve.mjs [port]
import { createServer } from 'node:http';
import { createReadStream } from 'node:fs';
import { stat } from 'node:fs/promises';
import { dirname, extname, join, normalize, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = dirname(fileURLToPath(import.meta.url));
const wanted = Number(process.argv[2] ?? process.env.PORT ?? 4173);
const types = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8', '.json': 'application/json; charset=utf-8', '.svg': 'image/svg+xml',
  '.png': 'image/png', '.md': 'text/plain; charset=utf-8',
};

const server = createServer(async (req, res) => {
  try {
    const path = decodeURIComponent(new URL(req.url, 'http://x').pathname);
    const file = normalize(join(root, path === '/' ? 'index.html' : path));
    if (file !== root && !file.startsWith(root + sep)) throw Object.assign(new Error(), { code: 'ENOENT' });
    const info = await stat(file);
    if (!info.isFile()) throw Object.assign(new Error(), { code: 'ENOENT' });
    res.writeHead(200, { 'content-type': types[extname(file)] ?? 'application/octet-stream', 'content-length': info.size, 'cache-control': 'no-cache' });
    if (req.method === 'HEAD') res.end();
    else createReadStream(file).pipe(res);
  } catch (error) {
    res.writeHead(error.code === 'ENOENT' ? 404 : 400, { 'content-type': 'text/plain' }).end('Not found');
  }
});

let port = wanted;
server.on('error', (error) => {
  // An explicitly requested port is honoured or refused; only the default moves on to the next free one.
  if (error.code === 'EADDRINUSE' && process.argv[2] === undefined && port < wanted + 20) server.listen(++port, '127.0.0.1');
  else { console.error(error.message); process.exit(1); }
});
server.on('listening', () => console.log(`Clay Workbench: http://localhost:${server.address().port}/`));
server.listen(port, '127.0.0.1');
