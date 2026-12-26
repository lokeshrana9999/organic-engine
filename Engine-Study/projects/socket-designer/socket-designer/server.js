// Dependency-free static server for the Socket Designer editor.
//   npm start                     -> http://127.0.0.1:5173/app/
//   npm start -- --port 8080      -> another port (0 picks a free one)
import http from 'node:http';
import { createReadStream } from 'node:fs';
import { readdir, readFile, realpath, stat } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const ROOT = path.dirname(fileURLToPath(import.meta.url));
const HOST = '127.0.0.1';

// Only these folders are ever served.
const PUBLIC = new Set(['app', 'src', 'vendor', 'fixtures', 'presets', 'examples']);

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.md': 'text/plain; charset=utf-8',
};

const HEADERS = {
  'Cache-Control': 'no-cache',
  'X-Content-Type-Options': 'nosniff',
  'Referrer-Policy': 'no-referrer',
  // Keeps the page honest about running offline: anything non-local is blocked by the browser.
  'Content-Security-Policy':
    "default-src 'self'; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; connect-src 'self'; object-src 'none'; base-uri 'none'",
};

/** Lists the JSON files the editor offers in its menus. */
export async function catalog(root) {
  const list = async (dir) => {
    const names = await readdir(path.join(root, dir)).catch(() => []);
    const out = [];
    for (const file of names.filter((n) => n.endsWith('.json')).sort()) {
      try {
        const { schema, name, description } = JSON.parse(await readFile(path.join(root, dir, file), 'utf8'));
        out.push({ file, path: `${dir}/${file}`, schema, name, description });
      } catch (error) {
        out.push({ file, path: `${dir}/${file}`, error: error.message });
      }
    }
    return out;
  };
  return { negative: await list('fixtures/negative'), presets: await list('presets') };
}

/** Resolves a URL path to a file inside a public folder, or null. */
async function resolvePublic(root, urlPath) {
  let decoded;
  try { decoded = decodeURIComponent(urlPath); } catch { return null; }
  if (decoded.includes('\0') || decoded.includes('\\')) return null;
  const parts = decoded.split('/').filter(Boolean);
  if (!parts.length || parts.some((p) => p.startsWith('.')) || !PUBLIC.has(parts[0])) return null;
  let file = path.join(root, ...parts);
  try {
    if ((await stat(file)).isDirectory()) file = path.join(file, 'index.html');
    file = await realpath(file); // follow links, then check where they really lead
  } catch { return null; }
  const base = await realpath(path.join(root, parts[0]));
  return file === base || file.startsWith(base + path.sep) ? file : null;
}

export function createServer(root = ROOT) {
  return http.createServer(async (req, res) => {
    const send = (code, body, headers = {}) => {
      res.writeHead(code, { ...HEADERS, 'Content-Type': 'text/plain; charset=utf-8', ...headers });
      res.end(req.method === 'HEAD' ? undefined : body);
    };
    try {
      if (req.method !== 'GET' && req.method !== 'HEAD') return send(405, 'Method not allowed\n', { Allow: 'GET, HEAD' });
      const pathname = req.url.split(/[?#]/, 1)[0]; // raw on purpose: URL() would normalise "..", hiding it
      if (pathname === '/' || pathname === '/app') return send(302, '', { Location: '/app/' });
      if (pathname === '/catalog.json') return send(200, JSON.stringify(await catalog(root)), { 'Content-Type': MIME['.json'] });
      const file = await resolvePublic(root, pathname);
      if (!file) return send(404, 'Not found\n');
      const { size } = await stat(file);
      res.writeHead(200, { ...HEADERS, 'Content-Type': MIME[path.extname(file).toLowerCase()] ?? 'application/octet-stream', 'Content-Length': size });
      if (req.method === 'HEAD') return res.end();
      createReadStream(file).on('error', () => res.destroy()).pipe(res);
    } catch (error) {
      console.error(error);
      if (!res.headersSent) send(500, 'Server error\n'); else res.destroy();
    }
  });
}

/** Starts the server and resolves to { server, port, url }. */
export function start(port = 5173, root = ROOT) {
  return new Promise((resolve, reject) => {
    const server = createServer(root);
    server.once('error', reject);
    server.listen(port, HOST, () => {
      const actual = server.address().port;
      resolve({ server, port: actual, url: `http://${HOST}:${actual}/app/` });
    });
  });
}

function portFromArgs(argv) {
  const i = argv.findIndex((a) => a === '--port' || a.startsWith('--port='));
  if (i < 0) return 5173;
  const text = argv[i].includes('=') ? argv[i].split('=')[1] : argv[i + 1];
  const port = Number(text);
  if (!text || !Number.isInteger(port) || port < 0 || port > 65535) {
    console.error(`--port needs a whole number from 0 to 65535, got "${text ?? ''}".`);
    process.exit(1);
  }
  return port;
}

if (process.argv[1] && import.meta.url === pathToFileURL(await realpath(process.argv[1])).href) {
  const port = portFromArgs(process.argv.slice(2));
  try {
    const { url } = await start(port);
    console.log(`Socket Designer is running at ${url}\nPress Ctrl+C to stop.`);
  } catch (error) {
    console.error(error.code === 'EADDRINUSE' ? `Port ${port} is in use. Try: npm start -- --port ${port + 1}` : error.message);
    process.exit(1);
  }
}
