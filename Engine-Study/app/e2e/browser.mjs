// Headless browser helper. Uses the workspace's own Playwright and browser cache; blocks non-local requests.
import { createRequire } from 'node:module'; import { globSync, mkdirSync } from 'node:fs'; import { dirname, join, resolve } from 'node:path'; import { fileURLToPath } from 'node:url'; import { serve } from '../serve.mjs';
const here = dirname(fileURLToPath(import.meta.url)); export const WORK = resolve(here, '../..'), SHOTS = join(WORK, 'screenshots');
const { chromium } = createRequire(join(WORK, 'experiments/pw/package.json'))('playwright-core');
export async function launch({ path = 'index.html', width = 1440, height = 1000 } = {}) {
  const exe = globSync(join(WORK, 'experiments/.cache/browsers/*/**/*headless*shell*.exe').replaceAll('\\', '/'))[0]; const server = await serve(0);
  const profile = join(WORK, '.tmp/profile'); mkdirSync(profile, { recursive: true });
  const browser = await chromium.launch({ executablePath: exe, args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'], env: { ...process.env, TEMP: join(WORK, '.tmp'), TMP: join(WORK, '.tmp') } });
  const context = await browser.newContext({ viewport: { width, height }, acceptDownloads: true }), page = await context.newPage(), errors = [], blocked = [];
  await context.route('**/*', (r) => { const u = r.request().url(); if (/^(http:\/\/127\.0\.0\.1|blob:|data:)/.test(u)) return r.continue(); blocked.push(u); return r.abort(); });
  page.on('console', (m) => { if (m.type() === 'error' || (m.type() === 'warning' && !/ReadPixels|GL Driver|GPU stall/.test(m.text()))) errors.push(`${m.type()}: ${m.text().slice(0, 400)}`); }); page.on('pageerror', (e) => errors.push(`pageerror: ${String(e.stack ?? e).slice(0, 700)}`)); page.setDefaultTimeout(60000);
  await page.goto(server.url + path, { waitUntil: 'load' });
  const shot = async (name) => { const f = join(SHOTS, `${name}.png`); mkdirSync(dirname(f), { recursive: true }); await page.screenshot({ path: f, timeout: 120000 }); return f; };
  return { page, errors, blocked, shot, url: server.url, close: async () => { await browser.close(); await server.close(); } };
}
