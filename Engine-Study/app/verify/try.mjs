// node verify/try.mjs job '{"arg":1}'
import * as J from './jobs.mjs'; const t = performance.now(), r = J[process.argv[2]](JSON.parse(process.argv[3] ?? '{}')); console.log(JSON.stringify(r, null, 1).slice(0, 6000), Math.round(performance.now() - t) + 'ms');
