import {chromium} from 'playwright-core';import {globSync} from 'node:fs';
const exe=globSync('E:/Organic-3D-Research/experiments/.cache/browsers/*/**/*headless*shell*.exe')[0];console.log(exe);
const b=await chromium.launch({executablePath:exe,args:['--use-angle=swiftshader','--enable-unsafe-swiftshader','--ignore-gpu-blocklist']});
const p=await b.newPage();await p.setContent('<canvas>');console.log(b.version(),await p.evaluate(()=>{const g=document.querySelector('canvas').getContext('webgl2');return g&&g.getParameter(g.VERSION)}));await b.close();
