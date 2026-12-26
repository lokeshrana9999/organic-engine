// Loopback static server. Usage: node serve.mjs [port]
import http from 'node:http'; import { readFile, stat } from 'node:fs/promises'; import { extname, join, normalize, dirname } from 'node:path'; import { fileURLToPath } from 'node:url';
const root = dirname(fileURLToPath(import.meta.url)), TYPE = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.png': 'image/png', '.md': 'text/plain; charset=utf-8' };
export function serve(port = 4318) {
  const s = http.createServer(async (q, r) => { try { let p = decodeURIComponent(new URL(q.url, 'http://x').pathname); if (p.endsWith('/')) p += 'index.html'; const f = normalize(join(root, p)); if (!f.startsWith(root)) throw 0; const i = await stat(f); if (!i.isFile()) throw 0; r.writeHead(200, { 'content-type': TYPE[extname(f)] ?? 'application/octet-stream', 'cache-control': 'no-store' }); r.end(await readFile(f)); } catch { r.writeHead(404); r.end('not found'); } });
  return new Promise((ok, no) => { s.once('error', no); s.listen(port, '127.0.0.1', () => ok({ url: `http://127.0.0.1:${s.address().port}/`, close: () => new Promise((k) => s.close(k)) })); });
}
if (process.argv[1] === fileURLToPath(import.meta.url)) { const port = Number(process.argv[2] ?? process.env.PORT ?? 4318); serve(port).then((s) => console.log(`Tide Cradle V2 is running at ${s.url}\nPress Ctrl+C to stop.`), (e) => { console.error(e.code === 'EADDRINUSE' ? `Port ${port} is already in use. Try: node serve.mjs ${port + 1}` : e.message); process.exit(1); }); }
