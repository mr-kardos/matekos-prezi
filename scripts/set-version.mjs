// npm run set-version -- 1.6.0
// Sets the app's version everywhere it is written: package.json (+ package-lock.json), src-tauri/Cargo.toml and
// the title of README.md. The installers take it from package.json (src-tauri/tauri.conf.json points there).
// update.json – the "new version" notice the installed apps read – is NOT changed: edit it by hand once the new
// installers are published on GitHub.
import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const v = process.argv[2];
if (!/^\d+\.\d+\.\d+$/.test(v || '')) { console.error('Használat: npm run set-version -- 1.6.0'); process.exit(1); }
const root = fileURLToPath(new URL('..', import.meta.url));
const edit = (file, fn) => {
  const raw = readFileSync(root + file, 'utf8'), crlf = raw.includes('\r\n'), s = raw.replace(/\r\n/g, '\n');
  const out = fn(s);
  if (out === s) { console.warn('változatlan: ' + file); return; }
  writeFileSync(root + file, crlf ? out.replace(/\n/g, '\r\n') : out);
  console.log('frissítve: ' + file);
};
edit('package.json', s => s.replace(/("version":\s*")[^"]+(")/, `$1${v}$2`));
edit('package-lock.json', s => s.replace(/^(\{\s*"name":\s*"matekos-prezi",\s*"version":\s*")[^"]+(")/, `$1${v}$2`)
  .replace(/("packages":\s*\{\s*"":\s*\{\s*"name":\s*"matekos-prezi",\s*"version":\s*")[^"]+(")/, `$1${v}$2`));
edit('src-tauri/Cargo.toml', s => s.replace(/^(version\s*=\s*")[^"]+(")/m, `$1${v}$2`));
edit('README.md', s => s.replace(/^# Matekos Prezi [\d.]+/m, `# Matekos Prezi ${v}`));
console.log(`\nA verzió most ${v}. Az update.json-t (új verzió értesítő) csak a telepítők közzététele után írd át.`);
