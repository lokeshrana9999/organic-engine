// Pictures for agents, taken of the same page and the same scene the person looks at, in a browser window nobody sees.
import { existsSync } from 'node:fs';
import { chromium, type Browser, type Page } from 'playwright-core';

export interface Shot {
  revision: string; compare?: string; views: { name?: string; from?: number[]; to?: number[]; focus?: string }[]; isolate?: string[]; lines?: boolean;
  section?: { point: readonly number[]; normal: readonly number[]; cuts?: unknown[]; outlines?: { name: string; cuts: unknown[] }[]; lengths?: { from: readonly number[]; to: readonly number[]; mm: number }[] }; cutsAt?: unknown[][]; others?: unknown[]; width: number; height: number; clip?: string; times?: number[];
  map?: string; range?: readonly number[]; rest?: 'beside' | 'over'; fault?: unknown;
}
const IDLE_MS = 60_000;

/** The browser that is there: one named by hand, the one of this machine's Playwright, or an installed Chrome or Edge. */
async function open(): Promise<Browser> {
  const named = process.env.ORGANIC_BROWSER ?? ['/opt/pw-browsers/chromium'].find((p) => existsSync(p));
  const args = process.platform === 'win32' ? ['--use-angle=d3d11', '--ignore-gpu-blocklist'] : ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'], reasons: string[] = [];
  for (const how of named ? [{ executablePath: named }] : [{ channel: 'chrome' }, { channel: 'msedge' }, {}]) {
    try { return await chromium.launch({ headless: true, args, ...how }); } catch (error) { reasons.push(String(error).split('\n')[0]); }
  }
  throw new Error(`No browser could be started for pictures. Install Chrome or Edge, or name one in ORGANIC_BROWSER. ${reasons.at(-1)}`);
}

export class Camera {
  private browser?: Promise<Browser>;
  private timer?: NodeJS.Timeout;
  /** One picture at a time: they share the machine's graphics. */
  private last: Promise<unknown> = Promise.resolve();

  take(address: string, shot: Shot): Promise<{ png: Buffer; renderer: string }> {
    const next = this.last.then(() => this.shoot(address, shot));
    this.last = next.catch(() => {});
    return next;
  }

  private async shoot(address: string, shot: Shot): Promise<{ png: Buffer; renderer: string }> {
    clearTimeout(this.timer);
    this.browser ??= open();
    let page: Page | undefined;
    try {
      page = await (await this.browser).newPage({ viewport: { width: shot.width, height: shot.height }, deviceScaleFactor: 1 });
      const wrong: string[] = [];
      page.on('pageerror', (e) => wrong.push(String(e)));
      await page.goto(`${address}?capture=1`);
      try { await page.waitForFunction('window.capture', null, { timeout: 30_000 }); } catch { throw new Error(`The viewer page did not start. ${wrong[0] ?? ''}`); }
      const { data, renderer } = await page.evaluate((s) => (window as unknown as { capture(s: unknown): Promise<{ data: string; renderer: string }> }).capture(s), shot as unknown as Record<string, unknown>);
      return { png: Buffer.from(data.split(',')[1], 'base64'), renderer };
    } catch (error) {
      if (!(await this.browser?.catch(() => undefined))?.isConnected()) this.browser = undefined;
      throw error;
    } finally {
      await page?.close().catch(() => {});
      this.timer = setTimeout(() => { void this.close(); }, IDLE_MS).unref();
    }
  }

  async close(): Promise<void> { clearTimeout(this.timer); const b = this.browser; this.browser = undefined; await (await b?.catch(() => undefined))?.close(); }
}
