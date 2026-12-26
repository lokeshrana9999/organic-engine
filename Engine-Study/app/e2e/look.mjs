// node e2e/look.mjs name '{"a":1,"cam":"front"}' [name json ...]
import { launch } from './browser.mjs';
const b = await launch({ path: 'e2e/look.html', width: +(process.env.W ?? 1200), height: +(process.env.H ?? 860) }); await b.page.waitForFunction(() => window.ready).catch(() => {});
for (let i = 2; i + 1 < process.argv.length; i += 2) { try { console.log(process.argv[i], await b.page.evaluate((o) => window.show(o), JSON.parse(process.argv[i + 1]))); await b.page.waitForTimeout(400); await b.shot(process.argv[i]); } catch (e) { console.log(String(e).slice(0, 600)); } }
console.log(b.errors.slice(0, 6)); await b.close();
