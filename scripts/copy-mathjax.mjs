// Copies the parts of MathJax 4 and the math fonts that the app needs into
// public/mathjax so the desktop app works fully offline.
// Nothing is copied when the copy is already there for the same MathJax version (a stamp file says which), and a new
// copy is made in a folder of its own and then put in place – so "npm run dev" and "npm run build" started at the same
// time never delete each other's files halfway (that left the build without MathJax).
import { cpSync, mkdirSync, rmSync, existsSync, readFileSync, writeFileSync, renameSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('..', import.meta.url));
const nm = join(root, 'node_modules');
const out = join(root, 'public', 'mathjax'), STAMP = join(out, '.version');
const FONTS = ['bonum', 'pagella', 'termes', 'schola', 'modern', 'newcm', 'stix2', 'fira', 'dejavu'];
const version = [join(nm, 'mathjax'), ...FONTS.map(n => join(nm, '@mathjax', `mathjax-${n}-font`))]
  .map(d => JSON.parse(readFileSync(join(d, 'package.json'), 'utf8')).version).join(' ');

let have = null; try { have = readFileSync(STAMP, 'utf8'); } catch (e) { have = null; }
if (have === version && existsSync(join(out, 'core.js'))) { console.log('MathJax + 9 math fonts already in public/mathjax'); process.exit(0); }

const tmp = join(root, 'public', `.mathjax-${process.pid}`);
rmSync(tmp, { recursive: true, force: true });
mkdirSync(tmp, { recursive: true });
for (const f of ['startup.js', 'core.js', 'loader.js', 'input', 'output', 'adaptors', 'LICENSE']) {
  cpSync(join(nm, 'mathjax', f), join(tmp, f), { recursive: true });
}
// the 9 math fonts of the font sets
for (const name of FONTS) {
  const src = join(nm, '@mathjax', `mathjax-${name}-font`), dst = join(tmp, 'fonts', `mathjax-${name}-font`);
  mkdirSync(dst, { recursive: true });
  cpSync(join(src, 'svg.js'), join(dst, 'svg.js'));
  if (existsSync(join(src, 'svg'))) cpSync(join(src, 'svg'), join(dst, 'svg'), { recursive: true });
}
writeFileSync(join(tmp, '.version'), version);
rmSync(out, { recursive: true, force: true });
try { renameSync(tmp, out); } catch (e) { if (!existsSync(join(out, 'core.js'))) throw e; rmSync(tmp, { recursive: true, force: true }); }   // the other run was quicker
console.log('MathJax + 9 math fonts copied to public/mathjax');
