// node wait.mjs <file> <regex>: returns once the file matches, or after 9.5 minutes.
import { existsSync, readFileSync } from 'node:fs';
const [file, re] = process.argv.slice(2), t0 = Date.now(), look = () => {
  if ((existsSync(file) && new RegExp(re, 'm').test(readFileSync(file, 'utf8'))) || Date.now() - t0 > 570000) return console.log('waited', Math.round((Date.now() - t0) / 1000), 's');
  setTimeout(look, 2000);
};
look();
