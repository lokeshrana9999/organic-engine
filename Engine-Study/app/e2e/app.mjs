// quick look at the main app: node e2e/app.mjs out 'js to run in page (async)' ...
import { launch } from './browser.mjs';
const b = await launch({ width: 1440, height: 1000 }); const ready = () => b.page.waitForFunction(() => ['valid', 'failed'].includes(window.tide?.S.phase), null, { timeout: 120000 }).catch(() => console.log('timeout', b.errors));
await ready(); for (let i = 2; i + 1 < process.argv.length; i += 2) { const r = await b.page.evaluate(`(async()=>{const {S,actions:A,view}=window.tide;${process.argv[i + 1]}})()`); await b.page.waitForTimeout(150); await ready(); await b.page.waitForTimeout(900); await b.shot(process.argv[i]); console.log(process.argv[i], r ?? '', await b.page.evaluate(() => [tide.S.phase, document.querySelector('#verdict').textContent, Math.round(tide.S.solveMs), Math.round(tide.S.latency)].join(' | '))); }
console.log(b.errors.slice(0, 5)); await b.close();
