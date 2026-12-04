// npm run lint: ESLint over the code – the editor's parts joined (as the app is built), the other modules one by
// one, and the scripts / tests. Errors fail; unused names are listed as warnings.
import { ESLint } from 'eslint';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { joinParts } from '../vite.config.js';
import { rules, languageOptions } from '../eslint.config.js';

const root = fileURLToPath(new URL('..', import.meta.url));
const main = path.join(root, 'src', 'prezi', 'main.js'), partsDir = path.join(root, 'src', 'prezi', 'main');
const eslint = new ESLint({ cwd: root });
const joinedLint = new ESLint({ cwd: root, overrideConfigFile: true, overrideConfig: [{ languageOptions, rules }] });

const { code, parts } = joinParts(main);
const joined = await joinedLint.lintText(code, { filePath: main });
// lines of the joined file -> part file and line, for readable messages
const starts = []; let line = 1;
for (const p of parts) { const n = code.split('\n').length && (await import('node:fs')).readFileSync(p, 'utf8').replace(/\r\n/g, '\n').replace(/\n$/, '').split('\n').length; starts.push({ p, from: line, to: line + n - 1 }); line += n; }
const where = l => { const s = starts.find(x => l >= x.from && l <= x.to); return s ? `${path.relative(root, s.p)}:${l - s.from + 1}` : `src/prezi/main.js:${l}`; };

const others = (await eslint.lintFiles(['src/**/*.js', 'scripts/**/*.mjs', 'tests/**/*.mjs', '*.js'])).filter(r => r.filePath !== main && path.dirname(r.filePath) !== partsDir);
let errors = 0, warnings = 0;
for (const m of joined[0].messages) { (m.severity === 2 ? errors++ : warnings++); console.log(`${m.severity === 2 ? 'error' : 'warn '}  ${where(m.line)}  ${m.message}`); }
for (const r of others) for (const m of r.messages) { (m.severity === 2 ? errors++ : warnings++); console.log(`${m.severity === 2 ? 'error' : 'warn '}  ${path.relative(root, r.filePath)}:${m.line}  ${m.message}`); }
console.log(`\n${errors} hiba, ${warnings} figyelmeztetés`);
process.exit(errors ? 1 : 0);
