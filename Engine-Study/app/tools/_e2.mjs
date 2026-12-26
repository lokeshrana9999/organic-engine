import { patch } from './patch.mjs';
patch('e2e/run.mjs', [["const test = async (name, f) => {", "const only = process.argv.slice(2).join(' ').toLowerCase(), test = async (name, f) => { if (only && !name.toLowerCase().includes(only) && !/opens on/.test(name)) return;"]]);
