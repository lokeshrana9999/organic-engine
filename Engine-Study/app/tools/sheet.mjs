// node tools/sheet.mjs out.png a.png b.png ... : contact sheet (2 columns) via the browser
import { launch } from '../e2e/browser.mjs'; import fs from 'node:fs';
const [,, out, ...files] = process.argv, W = 1200, H = 860, b = await launch({ path: 'e2e/look.html', width: W, height: H * Math.ceil(files.length / 2) / 2 }); const imgs = files.map((f) => `data:image/png;base64,${fs.readFileSync(`../screenshots/${f}.png`).toString('base64')}`);
await b.page.setContent(`<body style="margin:0;display:grid;grid-template-columns:1fr 1fr">${imgs.map((s) => `<img src="${s}" style="width:100%;display:block">`).join('')}`); await b.page.waitForTimeout(300); await b.shot(out); await b.close();
