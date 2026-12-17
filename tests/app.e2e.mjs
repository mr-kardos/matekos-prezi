// The whole app in a real (headless) Chrome. Run with:  npm run test:app
// (it builds the app first; the first time:  npx playwright install chromium   – or set CHROME_PATH to a Chrome)
//
// Older presentations: every bundled template (src/presets/*.mprezi) and every file listed in MPREZI_COMPAT
// (paths separated by ";" on Windows, ":" elsewhere) is opened, every slide is drawn, and the file is saved and
// opened again: nothing may be lost on the way. With MPREZI_BASELINE set to a folder, the first run writes what
// it saw there, later runs compare with it (e.g. to check a new version against the one before).
import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync, existsSync, writeFileSync, mkdirSync } from 'node:fs';
import path from 'node:path';
import { preview } from 'vite';
import { chromium } from 'playwright';
import JSZip from 'jszip';
import { createHash } from 'node:crypto';
import { convertSpacing } from '../src/prezi/model.js';

let server, browser, page, url;
const errors = [];
/** The desktop app's content security policy (tauri.conf.json), with the hashes Tauri adds for the inline scripts. */
function appCsp() {
  const root = path.join(path.dirname(new URL(import.meta.url).pathname.replace(/^\/(\w:)/, '$1')), '..');
  const csp = JSON.parse(readFileSync(path.join(root, 'src-tauri', 'tauri.conf.json'), 'utf8')).app.security.csp;
  const html = readFileSync(path.join(root, 'dist', 'index.html'), 'utf8');
  const hashes = [...html.matchAll(/<script>([\s\S]*?)<\/script>/g)].map(m => `'sha256-${createHash('sha256').update(m[1]).digest('base64')}'`);
  return Object.entries({ ...csp, 'script-src': csp['script-src'] + ' ' + hashes.join(' ') }).map(([k, v]) => `${k} ${v}`).join('; ');
}
const cspErrors = [];
before(async () => {
  server = await preview({ preview: { port: 0, strictPort: false, open: false, headers: { 'Content-Security-Policy': appCsp() } }, logLevel: 'silent' });
  url = server.resolvedUrls.local[0];
  browser = await chromium.launch(process.env.CHROME_PATH ? { executablePath: process.env.CHROME_PATH } : {});
  page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
  page.on('pageerror', e => errors.push(String(e.stack || e)));
  page.on('console', m => { if (/Content Security Policy|Refused to/i.test(m.text())) cspErrors.push(m.text()); });
});
after(async () => { await browser?.close(); await new Promise(r => server?.httpServer.close(r)); });
const noErrors = what => { assert.deepEqual(errors.splice(0), [], `errors after: ${what}`); assert.deepEqual(cspErrors.splice(0), [], `blocked by the content security policy: ${what}`); };
/** Wait until a condition holds in the page (instead of a fixed time: the app may be slower on a busy computer). */
const until = (fn, arg, timeout = 8000) => page.waitForFunction(fn, arg, { timeout }).then(() => true, () => false);

test('starts without errors', async () => {
  await page.goto(url, { waitUntil: 'load' }); await until(() => !!window.mprezi); await page.waitForTimeout(300);
  noErrors('start');
});

const here = path.dirname(new URL(import.meta.url).pathname.replace(/^\/(\w:)/, '$1'));
const presetDir = path.join(here, '..', 'src', 'presets');
const compat = [
  ...readdirSync(presetDir).filter(f => f.endsWith('.mprezi')).map(f => path.join(presetDir, f)),
  ...(process.env.MPREZI_COMPAT || '').split(path.delimiter).filter(Boolean)
];

/** The manifest without what is written differently every time (the zip's media names are rebuilt on save). */
async function manifestOf(bytes) {
  const z = await JSZip.loadAsync(bytes), m = JSON.parse(await z.file('manifest.json').async('string'));
  const media = {};
  for (const [k, name] of Object.entries(m.media ?? {})) media[k] = (await z.file(name).async('uint8array')).length;
  delete m.media; delete m.app; delete m.minVersion;
  return { m, media };
}

/** Where two values differ (paths, at most 10), e.g. ["slides.3.objects.2.doc.content.0.attrs.shade: null ≠ undefined"]. */
// A text box's height is not compared: the app measures it again whenever it draws the box (auto height).
function diff(x, y, at, out = []) {
  if (out.length >= 10) return out;
  if (x && y && typeof x === 'object' && typeof y === 'object') {
    for (const k of new Set([...Object.keys(x), ...Object.keys(y)])) if (!(k === 'h' && x.type === 'text')) diff(x[k], y[k], at + '.' + k, out);
  } else if (x !== y) out.push(`${at}: ${JSON.stringify(x)?.slice(0, 80)} ≠ ${JSON.stringify(y)?.slice(0, 80)}`);
  return out;
}

/** Opens a file in the app, draws every slide, and reports what is on them. */
async function openAndLook(bytes, name, shots) {
  await page.evaluate(([b, n]) => window.mprezi.openBuffer(new Uint8Array(b).buffer, n), [[...bytes], name]);
  assert.ok(await until(n => window.mprezi.doc?.title === n.replace(/\.mprezi$/, ''), name), 'opened: ' + name);
  await page.waitForTimeout(300);
  const count = await page.evaluate(() => window.mprezi.slideCount), slides = [];
  for (let i = 0; i < count; i++) {
    await page.evaluate(i => window.mprezi.gotoSlide(i), i);
    await until(() => !document.querySelector('#stage .mpending'), null, 15000);
    if (shots) { mkdirSync(shots, { recursive: true }); await page.locator('#stage').screenshot({ path: path.join(shots, `${name}-${String(i + 1).padStart(2, '0')}.png`) }); }
    slides.push(await page.evaluate(() => {
      const st = document.querySelector('#stage');
      return {
        formulas: st.querySelectorAll('.math').length,
        broken: st.querySelectorAll('.math [data-mjx-error], .math merror, .math [data-mml-node="merror"], .math.broken').length,
        text: [...st.querySelectorAll('.obj.text')].map(e => e.innerText.replace(/\s+/g, ' ').trim()).filter(Boolean).join(' | ')
      };
    }));
  }
  return slides;
}

for (const file of compat) {
  test('older presentation opens, draws and saves without loss: ' + path.basename(file), async () => {
    if (!existsSync(file)) return;
    const bytes = readFileSync(file), name = path.basename(file);
    const shots = process.env.MPREZI_BASELINE && path.join(process.env.MPREZI_BASELINE, existsSync(path.join(process.env.MPREZI_BASELINE, name + '.json')) ? 'now' : 'before');
    const seen = await openAndLook(bytes, name, shots);
    noErrors('opening ' + name);
    const saved = await page.evaluate(() => window.mprezi.packMprezi().then(u => [...u]));
    const a = await manifestOf(bytes), b = await manifestOf(new Uint8Array(saved));
    delete a.m.title; delete b.m.title;                                // the title follows the file name
    if (!a.m.slides?.length) {                                          // a template file without slides gets one empty slide
      assert.equal(b.m.slides.length, 1, 'one empty slide added'); assert.ok(b.m.templates[b.m.slides[0].template], 'on a layout of the file');
      b.m.slides = a.m.slides;
    }
    if (a.m.comments === undefined && Array.isArray(b.m.comments) && !b.m.comments.length) delete b.m.comments;   // no comments either way
    // a file before version 5: its paragraph spacing is converted to Doksi's once (src/prezi/model.js) – and nothing else
    if (!(a.m.version >= 5)) { convertSpacing(a.m); a.m.version = 5; assert.equal(b.m.version, 5, 'saved as version 5'); }
    // the text styles get the settings a file did not have yet with their default values (as for any older file)
    const DEF = {line: 1.25, spaceBefore: 0, spaceAfter: 0, contextual: false, listCtx: true};
    for (const [k, st] of Object.entries(b.m.styles || {})) for (const [p, v] of Object.entries(DEF)) if (!(p in (a.m.styles?.[k] || {})) && st[p] === v) delete st[p];
    assert.deepEqual(b.media, Object.fromEntries(Object.entries(a.media).filter(([k]) => k in b.media)), 'pictures and videos unchanged');
    for (const part of ['slides', 'templates', 'master', 'styles', 'colors', 'comments', 'font', 'size'])
      assert.deepEqual(diff(b.m[part], a.m[part], part), [], `${part} unchanged by open + save`);
    const again = await openAndLook(new Uint8Array(saved), name);
    noErrors('reopening ' + name);
    assert.deepEqual(again, seen, 'the saved copy looks the same');
    const dir = process.env.MPREZI_BASELINE;
    if (dir) {
      mkdirSync(dir, { recursive: true });
      const f = path.join(dir, name + '.json'), now = { slides: seen, manifest: b.m };
      if (!existsSync(f)) writeFileSync(f, JSON.stringify(now, null, 1));
      else {
        const old = JSON.parse(readFileSync(f, 'utf8'));
        assert.deepEqual(diff(now.manifest.slides, old.manifest.slides, 'slides'), [], 'saved slides same as the baseline version');
        old.slides.forEach((s, i) => {
          assert.equal(seen[i].formulas, s.formulas, `slide ${i + 1}: formula count`);
          assert.ok(seen[i].broken <= s.broken, `slide ${i + 1}: no new broken formulas`);
        });
      }
    }
  });
}

/** A presentation as a file another program (or a newer version) could have written. */
async function makeFile(manifest, media = {}) {
  const z = new JSZip(), files = {};
  for (const [k, b64] of Object.entries(media)) { files[k] = `media/${k}.png`; z.file(files[k], b64, { base64: true }); }
  z.file('manifest.json', JSON.stringify({ format: 'mprezi', version: 4, app: 'matekos-prezi', ...manifest, media: { ...files, ...(manifest.media || {}) } }));
  return z.generateAsync({ type: 'uint8array' });
}
const box = (id, doc, extra = {}) => ({ id, type: 'text', x: 100, y: 100, w: 600, h: 80, rot: 0, size: 30, color: '#000000', align: 'left', doc, ...extra });
const para = t => ({ type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text: t }] }] });
const base = slides => ({ title: 't', font: 'bonum', master: { background: null, bgColor: '#ffffff', objects: [] },
  templates: { ures: { name: 'Üres', ownBg: false, background: null, bgColor: '#ffffff', showMaster: true, objects: [] } }, slides });
const openNoWait = (bytes, name) => page.evaluate(([b, n]) => { window.mprezi.openBuffer(new Uint8Array(b).buffer, n); return true; }, [[...bytes], name]);

test('a booby-trapped file runs nothing; markup in its values is dropped', async () => {
  const evil = 'x"/><img src=x onerror="window.__pwned=1">';
  const bytes = await makeFile({ ...base([{ id: 's1', template: 'ures', anims: [], objects: [
    { id: 'sh1', type: 'shape', shape: 'rect', x: 10, y: 10, w: 100, h: 100, rot: 0, fill: evil, stroke: evil },
    box('t1', para('Szia'), { color: evil })] }]), colors: [evil], styles: { title: { size: 40, color: evil } } });
  await openNoWait(bytes, 'gonosz.mprezi');
  assert.ok(await until(() => window.mprezi.doc?.title === 'gonosz'), 'opened');
  await page.waitForTimeout(800);
  assert.equal(await page.evaluate(() => window.__pwned), undefined, 'no script ran');
  assert.equal(await page.evaluate(() => document.querySelectorAll('#stage img[src="x"]').length), 0, 'no injected element');
  assert.equal(await page.evaluate(() => window.mprezi.doc.slides[0].objects[0].fill), undefined);
  assert.match(await page.evaluate(() => document.querySelector('#toast').textContent), /gyanús beállítást kihagytam/);
  noErrors('booby-trapped file');
});

test('a file from a newer version: asked first (Enter = no), unknown text is shown, never edited, saved unchanged', async () => {
  const future = { type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'régi' }] }, { type: 'hologram', attrs: { z: 1 }, content: [{ type: 'text', text: 'jövő' }] }] };
  const bytes = await makeFile({ ...base([{ id: 's1', template: 'ures', anims: [], objects: [box('fut', future), box('ok', para('Olvasható'), { y: 300 })] }]), minVersion: '9.9.9' });
  const before = await page.evaluate(() => window.mprezi.doc.title);
  await openNoWait(bytes, 'jovo.mprezi');
  assert.ok(await until(() => !document.querySelector('#cfm').hidden), 'asks before opening');
  assert.match(await page.evaluate(() => document.querySelector('#cfmMsg').textContent), /9\.9\.9/);
  await page.keyboard.press('Enter');                                   // the safe choice is focused: not opened
  assert.ok(await until(() => document.querySelector('#cfm').hidden));
  await page.waitForTimeout(300);
  assert.equal(await page.evaluate(() => window.mprezi.doc.title), before, 'Enter did not open it');
  await openNoWait(bytes, 'jovo.mprezi');
  assert.ok(await until(() => !document.querySelector('#cfm').hidden));
  await page.click('#cfm .btn.danger:not([hidden])');
  assert.ok(await until(() => window.mprezi.doc?.title === 'jovo'), 'opened when asked to');
  await page.waitForTimeout(500);
  assert.equal(await page.evaluate(() => document.querySelectorAll('#stage .unreadable').length), 1, 'notice instead of an empty box');
  assert.match(await page.evaluate(() => document.querySelector('#stage').innerText), /Olvasható/);
  await page.evaluate(() => window.mprezi.enterEdit('fut'));
  assert.equal(await page.evaluate(() => !!window.mprezi.editor), false, 'cannot be opened for editing');
  const saved = await page.evaluate(() => window.mprezi.packMprezi().then(u => [...u]));
  const z = await JSZip.loadAsync(new Uint8Array(saved)), m = JSON.parse(await z.file('manifest.json').async('string'));
  assert.deepEqual(m.slides[0].objects[0].doc, future, 'the unknown content is saved unchanged');
  assert.equal(m.minVersion, '9.9.9', 'the file still says which version it needs');
  noErrors('newer file');
});

test('a missing picture does not keep the presentation from opening', async () => {
  const bytes = await makeFile({ ...base([{ id: 's1', template: 'ures', anims: [], objects: [{ id: 'p1', type: 'image', x: 0, y: 0, w: 100, h: 100, rot: 0, media: 'gone' }, box('t', para('Megmaradt'))] }]), media: { gone: 'media/gone.png' } });
  await openNoWait(bytes, 'hianyos.mprezi');
  assert.ok(await until(() => window.mprezi.doc?.title === 'hianyos'), 'opened');
  await page.waitForTimeout(800);
  assert.match(await page.evaluate(() => document.querySelector('#toast').textContent), /hiányzik/);
  assert.match(await page.evaluate(() => document.querySelector('#stage').innerText), /Megmaradt/);
  noErrors('missing picture');
});

test('PowerPoint import: equations of PowerPoint\'s own equation editor become formulas (not a picture)', async () => {
  const bytes = await makeFile(base([{ id: 's1', template: 'ures', anims: [], objects: [box('t', para('Képlet:'))] }]));
  await openNoWait(bytes, 'export.mprezi');
  assert.ok(await until(() => window.mprezi.doc?.title === 'export'));
  const pptx = await page.evaluate(() => window.mprezi.buildPptx().then(b => b.arrayBuffer()).then(a => [...new Uint8Array(a)]));
  const z = await JSZip.loadAsync(new Uint8Array(pptx));
  const sp = `<mc:AlternateContent xmlns:mc="http://schemas.openxmlformats.org/markup-compatibility/2006" xmlns:a14="http://schemas.microsoft.com/office/drawing/2010/main">
    <mc:Choice Requires="a14"><p:sp><p:nvSpPr><p:cNvPr id="77" name="Szövegdoboz 1"/><p:cNvSpPr txBox="1"/><p:nvPr/></p:nvSpPr>
      <p:spPr><a:xfrm><a:off x="914400" y="1828800"/><a:ext cx="6000000" cy="900000"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></p:spPr>
      <p:txBody><a:bodyPr wrap="square"/><a:lstStyle/><a:p><a:r><a:rPr lang="hu-HU" sz="2800"/><a:t>Tehát </a:t></a:r>
        <a14:m><m:oMathPara xmlns:m="http://schemas.openxmlformats.org/officeDocument/2006/math"><m:oMath><m:f><m:num><m:r><m:t>1</m:t></m:r></m:num><m:den><m:r><m:t>2</m:t></m:r></m:den></m:f></m:oMath></m:oMathPara></a14:m>
      </a:p></p:txBody></p:sp></mc:Choice>
    <mc:Fallback><p:sp><p:nvSpPr><p:cNvPr id="77" name="Szövegdoboz 1"/><p:cNvSpPr txBox="1"/><p:nvPr/></p:nvSpPr>
      <p:spPr><a:xfrm><a:off x="914400" y="1828800"/><a:ext cx="6000000" cy="900000"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom><a:blipFill><a:blip r:embed="rIdNope"/></a:blipFill></p:spPr>
      <p:txBody><a:bodyPr/><a:lstStyle/><a:p><a:r><a:rPr lang="hu-HU"/><a:t> </a:t></a:r></a:p></p:txBody></p:sp></mc:Fallback></mc:AlternateContent>`;
  // a link in the text, and a box with only a slide number field
  const more = `<p:sp><p:nvSpPr><p:cNvPr id="78" name="Link"/><p:cNvSpPr txBox="1"/><p:nvPr/></p:nvSpPr><p:spPr><a:xfrm><a:off x="914400" y="3200400"/><a:ext cx="6000000" cy="600000"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></p:spPr>
      <p:txBody><a:bodyPr/><a:lstStyle/><a:p><a:r><a:rPr lang="hu-HU"><a:hlinkClick r:id="rIdLink"/></a:rPr><a:t>GeoGebra</a:t></a:r></a:p></p:txBody></p:sp>
    <p:sp><p:nvSpPr><p:cNvPr id="79" name="Diaszám"/><p:cNvSpPr txBox="1"/><p:nvPr/></p:nvSpPr><p:spPr><a:xfrm><a:off x="10000000" y="6000000"/><a:ext cx="900000" cy="400000"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></p:spPr>
      <p:txBody><a:bodyPr/><a:lstStyle/><a:p><a:fld id="{B6F15528-21DE-4FAA-801E-634DDDAF4B2B}" type="slidenum"><a:rPr lang="hu-HU"/><a:t>3</a:t></a:fld></a:p></p:txBody></p:sp>`;
  const name = Object.keys(z.files).find(f => /^ppt\/slides\/slide\d+\.xml$/.test(f)), relName = name.replace('slides/', 'slides/_rels/') + '.rels';
  z.file(name, (await z.file(name).async('string')).replace('</p:spTree>', sp + more + '</p:spTree>'));
  z.file(relName, (await z.file(relName).async('string')).replace('</Relationships>', '<Relationship Id="rIdLink" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/hyperlink" Target="https://www.geogebra.org/" TargetMode="External"/></Relationships>'));
  const out = await z.generateAsync({ type: 'uint8array' });
  await page.evaluate(b => { window.mprezi.importBuffer(new Uint8Array(b).buffer, 'egyenlet.pptx'); return true; }, [...out]);
  assert.ok(await until(() => !document.querySelector('#cfm').hidden, null, 20000), 'the import report');
  assert.match(await page.evaluate(() => document.querySelector('#cfmMsg').textContent), /Képletek: 1/);
  await page.keyboard.press('Enter');
  const tex = await page.evaluate(() => { const out = []; (function w(n) { if (n?.type === 'math') out.push(n.attrs.tex); (n?.content || []).forEach(w); })({ content: window.mprezi.doc.slides[0].objects.map(o => o.doc) }); return out; });
  assert.ok(tex.some(t => t.includes(String.fromCharCode(92) + 'frac{1}{2}')),'the equation is a formula: ' + JSON.stringify(tex));
  const objs = await page.evaluate(() => window.mprezi.doc.slides[0].objects.map(o => ({name: o.name, field: o.field || null, doc: JSON.stringify(o.doc || null)})));
  assert.ok(objs.some(o => /"type":"link","attrs":\{"href":"https:\/\/www\.geogebra\.org\/"/.test(o.doc)), 'the link is kept');
  assert.ok(objs.some(o => o.field === 'slideNumber'), 'the slide number is an automatic field');
  // exported again: the PowerPoint picture of the linked text opens the link
  const again = await page.evaluate(() => window.mprezi.buildPptx().then(b => b.arrayBuffer()).then(a => [...new Uint8Array(a)]));
  const z2 = await JSZip.loadAsync(new Uint8Array(again)), rels2 = await z2.file(relName).async('string');
  assert.match(rels2, /hyperlink" Target="https:\/\/www\.geogebra\.org\/" TargetMode="External"/);
  noErrors('equation import');
});

test('PowerPoint and PDF export run without errors (links, symbols the text font lacks, broken formulas)', async () => {
  const doc = { type: 'doc', content: [{ type: 'paragraph', content: [
    { type: 'text', text: 'Link ', marks: [{ type: 'link', attrs: { href: 'https://www.geogebra.org/' } }] },
    { type: 'text', text: 'x ≤ 2, a ∈ A → ✓ ' }, { type: 'math', attrs: { tex: 'x^2', display: false, wrap: true } },
    { type: 'math', attrs: { tex: 'x^{2', display: false, wrap: true } }] }] };
  await openNoWait(await makeFile(base([{ id: 's1', template: 'ures', anims: [], objects: [box('t', doc, { rot: 10 })] }])), 'exportpróba.mprezi');
  assert.ok(await until(() => window.mprezi.doc?.title === 'exportpróba'));
  await page.waitForTimeout(800);
  assert.equal(await page.evaluate(() => document.querySelectorAll('#stage .math .merr').length), 1, 'the broken formula is shown as red TeX');
  const pdf = await page.evaluate(() => window.mprezi.buildPdf('slides').then(b => b.size));
  const pptx = await page.evaluate(() => window.mprezi.buildPptx().then(b => b.size));
  assert.ok(pdf > 1000 && pptx > 1000);
  noErrors('export');
});

// ---------- editing and the keyboard ----------
const twoBoxes = () => base([{ id: 's1', template: 'ures', anims: [], objects: [box('a', para('Első')), box('b', para('Második'), { y: 300 })] }]);
async function freshDoc(name) {
  await openNoWait(await makeFile(twoBoxes()), name + '.mprezi');
  assert.ok(await until(n => window.mprezi.doc?.title === n, name));
  await page.waitForTimeout(400);
  await page.evaluate(() => { window.mprezi.exitEdit?.(); window.mprezi.setSel([]); });
}
const textOf = id => page.evaluate(id => { const o = window.mprezi.doc.slides[0].objects.find(x => x.id === id); const out = []; (function w(n) { if (n.type === 'text') out.push(n.text); else if (n.type === 'math') out.push('$' + n.attrs.tex + '$'); (n.content || []).forEach(w); })(o.doc); return out.join(''); }, id);

test('typing while a text box is selected goes into the box (no shapes from the one-letter shortcuts)', async () => {
  await freshDoc('gepeles');
  await page.evaluate(() => window.mprezi.setSel(['a']));
  await page.keyboard.type(' Erre', { delay: 20 });
  await page.keyboard.press('Escape');
  await page.waitForTimeout(300);
  assert.equal(await textOf('a'), 'Első Erre');
  assert.equal(await page.evaluate(() => window.mprezi.doc.slides[0].objects.length), 2, 'no ellipse or rectangle was added');
  noErrors('typing into a selected box');
});

test('$…$ typed in bold text gives a bold formula; Ctrl+Z inside a box goes back past the box', async () => {
  await freshDoc('visszavonas');
  await page.evaluate(() => { const o = window.mprezi.doc.slides[0].objects[0]; o.x = 50; window.mprezi.commit(); });   // a step before the editing
  await page.evaluate(() => window.mprezi.enterEdit('a'));
  await page.evaluate(() => window.mprezi.editor.chain().focus('end').toggleBold().run());
  for (const ch of ' $x^2$') await page.keyboard.type(ch, { delay: 15 });
  const marks = await page.evaluate(() => { let m = null; window.mprezi.editor.state.doc.descendants(n => { if (n.type.name === 'math') m = n.marks.map(x => x.type.name); }); return m; });
  assert.deepEqual(marks, ['bold'], 'the formula took the bold of the text');
  await page.keyboard.press('Escape'); await page.waitForTimeout(200);
  await page.evaluate(() => window.mprezi.enterEdit('a'));
  for (let i = 0; i < 12; i++) await page.keyboard.press('Control+z');
  await page.waitForTimeout(300);
  assert.equal(await page.evaluate(() => window.mprezi.doc.slides[0].objects[0].x), 100, 'the move before the editing was undone too');
  noErrors('undo');
});

test('Esc closes an open popup only (the selection stays); F1 shows the help', async () => {
  await freshDoc('esc');
  await page.evaluate(() => window.mprezi.setSel(['b']));
  await page.click('#bFile'); assert.ok(await until(() => !document.querySelector('#popFile').hidden));
  await page.keyboard.press('Escape');
  assert.ok(await until(() => document.querySelector('#popFile').hidden), 'the menu closed');
  assert.equal(await page.evaluate(() => window.mprezi.sel), 'b', 'the selection stayed');
  await page.keyboard.press('F1');
  assert.ok(await until(() => !document.querySelector('#helpBox').hidden), 'help');
  assert.match(await page.evaluate(() => document.querySelector('#helpBody').textContent), /Képletszerkesztő/);
  await page.keyboard.press('Escape');
  assert.ok(await until(() => document.querySelector('#helpBox').hidden));
  noErrors('Esc and help');
});

test('numbering started again stays apart from the list before it', async () => {
  const list = { type: 'doc', content: [{ type: 'orderedList', attrs: { start: 1 }, content: ['a', 'b', 'c', 'd'].map(t => ({ type: 'listItem', content: [{ type: 'paragraph', content: [{ type: 'text', text: t }] }] })) }] };
  await openNoWait(await makeFile(base([{ id: 's1', template: 'ures', anims: [], objects: [box('l', list, { h: 200 })] }])), 'lista.mprezi');
  assert.ok(await until(() => window.mprezi.doc?.title === 'lista'));
  await page.evaluate(() => {
    window.mprezi.enterEdit('l'); const ed = window.mprezi.editor; let pos = null;
    ed.state.doc.descendants((n, p) => { if (n.isText && n.text === 'c') pos = p; });
    ed.commands.setTextSelection(pos);
  });
  // "Számozás újrakezdése" (right-click menu) and "Kezdő szám: 1" do the same: start number 1 from this item on
  await page.evaluate(() => { document.querySelector('#numStart').value = '1'; document.querySelector('#numStartOk').click(); });
  await page.waitForTimeout(400);
  await page.evaluate(() => window.mprezi.exitEdit()); await page.waitForTimeout(300);
  const nums = await page.evaluate(() => [...document.querySelectorAll('#stage .obj[data-id="l"] .lm')].map(e => e.textContent.trim()));
  assert.deepEqual(nums.slice(2), ['1.', '2.'], 'the numbers start again: ' + nums.join(' '));
  noErrors('restart numbering');
});

test('every ribbon command and popup works', async () => {
  await freshDoc('szalag');
  const cmds = await page.evaluate(() => [...new Set([...document.querySelectorAll('.ribbon [data-cmd]')].map(b => b.dataset.cmd))]);
  for (const c of cmds) {
    if (/image|video|picture|kep|vid/i.test(c)) continue;          // these open the system's file dialog
    await page.evaluate(() => { window.mprezi.exitEdit?.(); window.mprezi.setSel(['a']); });
    await page.evaluate(c => document.querySelector(`[data-cmd="${c}"]`)?.click(), c); await page.waitForTimeout(120);
    await page.keyboard.press('Escape'); await page.keyboard.press('Escape');
    noErrors('command ' + c);
  }
  const pops = await page.evaluate(() => [...new Set([...document.querySelectorAll('[data-pop]')].filter(b => b.offsetParent).map(b => b.dataset.pop))]);
  for (const id of pops) {
    await page.evaluate(() => window.mprezi.setSel(['a']));
    await page.evaluate(id => document.querySelector(`[data-pop="${id}"]`).click(), id);
    await page.keyboard.press('Escape');
    noErrors('popup ' + id);
  }
  assert.ok(cmds.length > 10 && pops.length > 3, `${cmds.length} commands, ${pops.length} popups`);
});

test('pasting Word text into a text box being edited stays in that box', async () => {
  await freshDoc('wordpaste');
  await page.evaluate(() => window.mprezi.enterEdit('a'));
  await page.evaluate(() => {
    const dt = new DataTransfer();
    dt.setData('text/html', '<html xmlns:o="urn:schemas-microsoft-com:office:office" xmlns:w="urn:schemas-microsoft-com:office:word"><meta name=ProgId content=Word.Document><body><p class=MsoNormal> Wordből<sup>2</sup></p><table><tr><td>A</td><td>B</td></tr></table></body></html>');
    dt.setData('text/plain', ' Wordből2\nA\tB');
    window.mprezi.editor.view.dom.dispatchEvent(new ClipboardEvent('paste', { clipboardData: dt, bubbles: true, cancelable: true }));
  });
  await page.waitForTimeout(300);
  assert.equal(await page.evaluate(() => window.mprezi.doc.slides[0].objects.length), 2, 'no new boxes');
  assert.match(await page.evaluate(() => window.mprezi.editor.getHTML()), /Wordből<sup>2<\/sup>/);
  noErrors('Word paste');
});

test('signs typed as text are drawn like the formulas, with TeX-width spaces (as in Matekos Doksi)', async () => {
  await openNoWait(await makeFile(base([{ id: 's1', template: 'ures', anims: [], objects: [box('t', para('Ha x = 2 + y ≤ 3° és log x, akkor α'))] }])), 'jelek.mprezi');
  assert.ok(await until(() => window.mprezi.doc?.title === 'jelek'));
  assert.ok(await until(() => [...document.fonts].some(f => f.family.replace(/"/g, '') === 'MP bonum' && /U\+3D\b/i.test(f.unicodeRange)), null, 15000), 'the symbol font is added to the text font');
  await page.waitForTimeout(500);
  const kinds = await page.evaluate(() => [...document.querySelectorAll('#stage .obj[data-id="t"] [class^="msp-"]')].map(e => e.className));
  assert.deepEqual(kinds, ['msp-rel', 'msp-rel', 'msp-bin', 'msp-bin', 'msp-rel', 'msp-rel', 'msp-op'], 'spaces in the drawn box: ' + kinds.join(' '));
  await page.evaluate(() => window.mprezi.enterEdit('t')); await page.waitForTimeout(300);
  assert.equal(await page.evaluate(() => document.querySelectorAll('#stage .obj[data-id="t"] .ProseMirror [class^="msp-"]').length), 7, 'the same in the editor');
  assert.match(await page.evaluate(() => window.mprezi.editor.getText()), /x = 2 \+ y/, 'the text keeps its ordinary spaces');
  await page.evaluate(() => window.mprezi.exitEdit());
  const pdf = await page.evaluate(() => window.mprezi.buildPdf('slides').then(b => b.size));
  assert.ok(pdf > 1000);
  noErrors('symbols');
});

test('signs typed without spaces get TeX room; the cursor and the lines do not jump at a space', async () => {
  await openNoWait(await makeFile(base([{ id: 's1', template: 'ures', anims: [], objects: [box('t', para('a=1'), { h: 300 })] }])), 'kurzor.mprezi');
  assert.ok(await until(() => window.mprezi.doc?.title === 'kurzor'));
  assert.ok(await until(() => [...document.fonts].some(f => f.family.replace(/"/g, '') === 'MP Space rel'), null, 15000));
  await page.waitForTimeout(500);
  // as in Matekos Doksi: TeX's room as an inline margin on the sign (5/18 em beside a relation)
  assert.deepEqual(await page.evaluate(() => { const m = document.querySelector('#stage .obj[data-id="t"] .mso-rel'); return m && [m.style.marginLeft, m.style.marginRight]; }), ['0.2778em', '0.2778em']);
  await page.evaluate(() => { window.mprezi.enterEdit('t'); window.mprezi.editor.chain().focus('end').insertContent({ type: 'paragraph' }).run(); });
  const look = () => page.evaluate(() => { const s = getSelection(), r = s.getRangeAt(0).cloneRange(), q = r.getClientRects()[0] || r.getBoundingClientRect(); return { caret: Math.round(q.height), box: Math.round(document.querySelector('#stage .obj[data-id="t"] .ProseMirror').getBoundingClientRect().height) }; });
  await page.keyboard.type('x', { delay: 20 }); const a = await look();
  for (const ch of ' = 2 ') { await page.keyboard.type(ch, { delay: 20 }); assert.deepEqual(await look(), a, `after "${ch}"`); }
  await page.evaluate(() => window.mprezi.exitEdit());
  noErrors('cursor and spacing');
});

test('space after paragraphs: 0 in a new presentation (Doksi\'s spacing, version 5), kept in older ones – and the paragraph dialog shows what is drawn', async () => {
  const two = doc => ({ type: 'doc', content: [para('Első').content[0], para('Második').content[0]] });
  // a new presentation
  await page.evaluate(() => document.querySelector('#fNew').click());
  await page.waitForTimeout(300); if (await page.evaluate(() => !document.querySelector('#cfm').hidden)) await page.click('#cfm .btn.danger:not([hidden])');
  assert.ok(await until(() => window.mprezi.doc?.version === 5 && !('paraGap' in window.mprezi.doc)), 'new presentations have Doksi\'s spacing (version 5)');
  await page.evaluate(d => { const s = window.mprezi.doc.slides[0]; s.objects.push({ id: 'g', type: 'text', x: 100, y: 300, w: 600, h: 80, rot: 0, size: 29.33, color: '#000', align: 'left', doc: d }); window.mprezi.commit(); }, two());
  await page.waitForTimeout(400);
  assert.equal(await page.evaluate(() => parseFloat(getComputedStyle(document.querySelector('#stage .obj[data-id="g"] .ProseMirror > p')).paddingBottom)), 0);
  // an older presentation (no paraGap written): its look stays, and the dialog says so
  await openNoWait(await makeFile(base([{ id: 's1', template: 'ures', anims: [], objects: [box('g', two())] }])), 'regi.mprezi');
  assert.ok(await until(() => window.mprezi.doc?.title === 'regi'));
  await page.waitForTimeout(400);
  const drawn = await page.evaluate(() => Math.round(parseFloat(getComputedStyle(document.querySelector('#stage .obj[data-id="g"] .ProseMirror > p')).paddingBottom) * 0.75 * 10) / 10);
  assert.ok(drawn > 5, 'older presentations keep their gap: ' + drawn);
  await page.evaluate(() => { window.mprezi.enterEdit('g'); window.mprezi.editor.commands.setTextSelection(2); });
  await page.evaluate(() => document.querySelector('[data-pop="popPara"]').click()); await page.waitForTimeout(200);
  assert.equal(await page.evaluate(() => +document.querySelector('#popPara [data-pf="spaceAfter"]').value), drawn, 'the dialog shows the space really drawn');
  await page.keyboard.press('Escape'); await page.evaluate(() => window.mprezi.exitEdit());
  noErrors('paragraph gap');
});

test('the ¶ of a paragraph ending in a formula stands after the formula (closed bold box, growing brackets)', async () => {
  const d = { type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Igazold: ' }, { type: 'math', attrs: { tex: '1+3+5+\dots+(2n-1)=n^2', display: false, wrap: true } }] }] };
  d.content[0].content[1].attrs.tex = d.content[0].content[1].attrs.tex.replace('\\', String.fromCharCode(92));
  await openNoWait(await makeFile(base([{ id: 's1', template: 'ures', anims: [], objects: [box('f', d, { bold: true, w: 1000 })] }])), 'pilcrow.mprezi');
  assert.ok(await until(() => window.mprezi.doc?.title === 'pilcrow'));
  if (!(await page.evaluate(() => !!document.querySelector('#marksLayer .mk-par')))) await page.evaluate(() => document.querySelector('[data-cmd="marks"]').click());
  await page.waitForTimeout(2000);
  const r = await page.evaluate(() => {
    const end = Math.max(...[...document.querySelectorAll('#stage .obj[data-id="f"] .math mjx-container > svg')].map(s => s.getBoundingClientRect().right));
    const pil = [...document.querySelectorAll('#marksLayer .mk-par')].map(e => e.getBoundingClientRect().left);
    return { end, pil };
  });
  assert.ok(r.pil.some(x => Math.abs(x - r.end) < 6), `¶ at ${r.pil.join(', ')}, the formula ends at ${r.end}`);
  noErrors('pilcrow');
});

/* ---------- the look and the windows of Matekos Doksi: home screen, File / Open / Export menus, template box ---------- */
/** A second page of the app (its own window: own sessionStorage, the same autosave store). */
async function otherWindow(query = '') {
  const p = await browser.newPage({ viewport: { width: 1440, height: 900 } });
  const errs = []; p.on('pageerror', e => errs.push(String(e.stack || e)));
  await p.goto(url + query, { waitUntil: 'load' });
  await p.waitForFunction(() => !!window.mprezi, null, { timeout: 8000 });
  await p.waitForTimeout(300);
  return { p, errs };
}

test('home screen: new, open and PowerPoint import, the version, the wide lists (as in Matekos Doksi)', async () => {
  const { p, errs } = await otherWindow();
  const r = await p.evaluate(() => ({
    shown: !document.querySelector('#home').hidden,
    btns: [...document.querySelectorAll('#home .home-btns .hbtn')].map(b => [b.id, b.textContent.trim()]),
    ver: document.querySelector('#homeVer').textContent,
    card: getComputedStyle(document.querySelector('.home-card')).maxWidth,
    list: getComputedStyle(document.querySelector('.home-list')).maxWidth
  }));
  assert.ok(r.shown, 'the app starts on the home screen');
  assert.deepEqual(r.btns, [['homeNew', 'Új bemutató'], ['homeOpen', 'Meglévő megnyitása'], ['homePptx', 'PowerPoint (.pptx) importálása']]);
  assert.match(r.ver, /^v\d+\.\d+\.\d+/);
  assert.equal(r.card, '720px'); assert.equal(r.list, '692px');
  await p.close(); assert.deepEqual(errs, []);
});

test('File menu in the order of Matekos Doksi; "Megnyitás" opens a submenu on hover; no home screen item', async () => {
  await freshDoc('fajlmenu');
  await page.click('#bFile'); assert.ok(await until(() => !document.querySelector('#popFile').hidden));
  const items = await page.evaluate(() => [...document.querySelector('#popFile').children].map(e => e.classList.contains('psep') ? '—' : e.id));
  assert.deepEqual(items, ['fNew', 'fOpen', 'fImport', '—', 'fTheme', 'fHelp', 'fUpdates']);
  assert.match(await page.textContent('#fVer'), /^v\d+\.\d+\.\d+/);
  assert.match(await page.textContent('#fNew'), /Ctrl\/⌘\+N/); assert.match(await page.textContent('#fOpen'), /Ctrl\/⌘\+O/);
  await page.hover('#fOpen');
  assert.ok(await until(() => !document.querySelector('#popOpenSub').hidden), 'the submenu opened on hover');
  const sub = await page.evaluate(() => {
    const s = document.querySelector('#popOpenSub').getBoundingClientRect(), f = document.querySelector('#fOpen').getBoundingClientRect();
    return { browse: !!document.querySelector('#popOpenSub [data-open="browse"]'), right: s.left >= f.right - 1, expanded: document.querySelector('#fOpen').getAttribute('aria-expanded') };
  });
  assert.deepEqual(sub, { browse: true, right: true, expanded: 'true' });
  await page.hover('#fImport');
  assert.ok(await until(() => document.querySelector('#popOpenSub').hidden), 'leaving for another item closes the submenu');
  await page.hover('#fOpen'); assert.ok(await until(() => !document.querySelector('#popOpenSub').hidden));
  await page.keyboard.press('Escape');
  assert.ok(await until(() => document.querySelector('#popFile').hidden && document.querySelector('#popOpenSub').hidden), 'Esc closes both');
  noErrors('File menu');
});

test('Export menu: icons and notes like the menus of Matekos Doksi; the template box folds up and stays so', async () => {
  await freshDoc('exportmenu');
  await page.click('#bExport'); assert.ok(await until(() => !document.querySelector('#popExport').hidden));
  const ex = await page.evaluate(() => [...document.querySelectorAll('#popExport .mitem')].map(b => [b.id, !!b.querySelector('.cico svg'), b.querySelector('.clbl').textContent, b.querySelector('.phint')?.textContent]));
  assert.deepEqual(ex, [['expPptx2', true, 'PowerPoint (.pptx)', 'animációkkal'], ['expPdf2', true, 'PDF', 'diánként egy oldal'], ['expPdfSteps2', true, 'PDF lépésenként', 'lépésenként egy oldal']]);
  assert.ok(await page.evaluate(() => document.querySelector('#popExport').classList.contains('menu')));
  await page.keyboard.press('Escape');
  await page.click('#bTpl');
  assert.ok(await until(() => !!document.querySelector('#props section.psec.presetbox[data-sec="presets"]')), 'the template box is a section');
  const box = () => page.evaluate(() => { const s = document.querySelector('#props .presetbox'); return { closed: s.classList.contains('closed'), cards: s.querySelector('.pbgrid').offsetParent !== null, label: s.querySelector('.psec-h').textContent.trim() }; });
  assert.deepEqual(await box(), { closed: false, cards: true, label: 'Sablonok' });
  await page.click('#props .presetbox .psec-h');
  assert.deepEqual(await box(), { closed: true, cards: false, label: 'Sablonok' });
  await page.click('#bTpl'); await page.click('#bTpl');                 // closed and opened again: it stays folded up
  assert.ok(await until(() => !!document.querySelector('#props .presetbox')));
  assert.equal((await box()).closed, true);
  await page.click('#props .presetbox .psec-h');
  assert.equal((await box()).closed, false);
  await page.click('#bTpl');
  noErrors('export menu and template box');
});

test('desktop: New, Browse and a recent file open a new window (open_new_window), the window stays as it is', async () => {
  const { p, errs } = await otherWindow();
  await p.evaluate(() => {
    window.__calls = [];
    localStorage.setItem('matekosprezi.recent', JSON.stringify([{ path: 'C:\\Órák\\első bemutató.mprezi', at: Date.now() }]));
    // the desktop app's bridge, only for the File menu (set after the start, so the page itself started as in a browser)
    window.__TAURI_INTERNALS__ = { invoke: async (cmd, args) => { window.__calls.push([cmd, args]); return cmd === 'plugin:dialog|open' ? 'D:\\másik.mprezi' : null; }, transformCallback: () => 0 };
  });
  await p.evaluate(() => { document.querySelector('#home').hidden = true; });       // past the home screen
  const title0 = await p.evaluate(() => window.mprezi.doc.title);
  await p.click('#bFile'); await p.click('#fNew');
  await p.waitForFunction(() => window.__calls.some(c => c[0] === 'open_new_window'));
  await p.click('#bFile'); await p.hover('#fOpen');
  await p.waitForFunction(() => !document.querySelector('#popOpenSub').hidden);
  const recent = await p.evaluate(() => [...document.querySelectorAll('#popOpenSub [data-open-path]')].map(b => b.querySelector('.clbl').textContent));
  assert.deepEqual(recent, ['első bemutató']);
  await p.click('#popOpenSub [data-open-path]');
  await p.click('#bFile'); await p.hover('#fOpen'); await p.click('#popOpenSub [data-open="browse"]');
  await p.waitForFunction(() => window.__calls.filter(c => c[0] === 'open_new_window').length === 3);
  const wins = await p.evaluate(() => window.__calls.filter(c => c[0] === 'open_new_window').map(c => c[1].query));
  assert.deepEqual(wins, ['?action=new', '?open=' + encodeURIComponent('C:\\Órák\\első bemutató.mprezi'), '?open=' + encodeURIComponent('D:\\másik.mprezi')]);
  assert.equal(await p.evaluate(() => window.mprezi.doc.title), title0, 'this window keeps its presentation');
  await p.close(); assert.deepEqual(errs, []);
});

test('a window opened with ?action=new: an empty presentation of its own, no home screen, the address cleared', async () => {
  const before = await page.evaluate(() => window.mprezi.doc.title);
  const { p, errs } = await otherWindow('?action=new');
  const r = await p.evaluate(() => ({ home: !document.querySelector('#home').hidden, slides: window.mprezi.slideCount, title: window.mprezi.doc.title, search: location.search }));
  assert.equal(r.home, false); assert.equal(r.slides, 1); assert.notEqual(r.title, 'Másodfokú egyenletek', 'not the sample presentation');
  assert.equal(r.search, '', 'a reload (font change) does not start another new presentation');
  await p.reload({ waitUntil: 'load' }); await p.waitForFunction(() => !!window.mprezi); await p.waitForTimeout(300);
  assert.equal(await p.evaluate(() => location.search), '');
  await p.close(); assert.deepEqual(errs, []);
  assert.equal(await page.evaluate(() => window.mprezi.doc.title), before, 'the first window kept its own presentation');
  noErrors('new window');
});

test('a presentation without slides (e.g. a template file) opens with one empty slide instead of failing', async () => {
  const bytes = readFileSync(path.join(presetDir, 'elearning.mprezi'));
  assert.equal(JSON.parse(await (await JSZip.loadAsync(bytes)).file('manifest.json').async('string')).slides.length, 0, 'the file really has no slide');
  await openNoWait(bytes, 'diak nelkul.mprezi');
  assert.ok(await until(() => window.mprezi.doc?.title === 'diak nelkul'), 'it opened');
  await page.waitForTimeout(400);
  const r = await page.evaluate(() => ({ slides: window.mprezi.slideCount, layout: window.mprezi.doc.slides[0]?.template, known: !!window.mprezi.doc.templates[window.mprezi.doc.slides[0]?.template], toast: document.querySelector('#toast').textContent, thumbs: document.querySelectorAll('#slides .thumb, #slides [data-slide]').length }));
  assert.equal(r.slides, 1); assert.ok(r.known, `the slide uses a layout of the file (${r.layout})`);
  assert.doesNotMatch(r.toast, /nem nyitható meg/);
  noErrors('a presentation without slides');
});

test('Lektor mód as in Matekos Doksi: its options menu, signs grown with the text, labels no bigger than at 20 pt', async () => {
  const doc_ = { type: 'doc', content: [
    { type: 'paragraph', content: [{ type: 'text', text: 'Első sor' }] },
    { type: 'paragraph', attrs: { spaceAfter: 12 }, content: [{ type: 'text', text: 'és ' }, { type: 'math', attrs: { tex: 'x^2', display: false } }] },
    { type: 'bulletList', content: [{ type: 'listItem', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'pont' }] }] }] }] };
  await openNoWait(await makeFile({ ...base([{ id: 's1', template: 'ures', anims: [], objects: [box('L', doc_, { x: 0, size: 64, spaceAfter: 6 })] }]), version: 5 }), 'lektor.mprezi');
  assert.ok(await until(() => window.mprezi.doc?.title === 'lektor'));
  if (!await page.evaluate(() => document.querySelector('[data-cmd=marks]').classList.contains('on'))) await page.click('[data-cmd=marks]');
  assert.ok(await until(() => document.querySelectorAll('#marksLayer .mk-box[data-id="L"] .mk-par').length === 3), 'a ¶ for every paragraph');
  await page.evaluate(() => window.mprezi.setSel(['L']));                 // the paragraph labels: on the selected box only
  assert.ok(await until(() => !!document.querySelector('#marksLayer .mk-box[data-id="L"] .mk-devs')));
  const r = await page.evaluate(() => {
    const L = document.querySelector('#marksLayer .mk-box[data-id="L"]');
    const dev = L.querySelector('.mk-dev');
    return { k: +L.querySelector('.mk-b').style.getPropertyValue('--k'), kl: +L.querySelector('.mk-b').style.getPropertyValue('--kl'), sp: L.querySelectorAll('.mk-sp').length, devs: [...L.querySelectorAll('.mk-devs')].map(d => d.textContent),
      own: L.querySelectorAll('.mk-devs .mk-dev').length, label: parseFloat(getComputedStyle(dev).fontSize),
      par: parseFloat(getComputedStyle(L.querySelector('.mk-par')).fontSize) };
  });
  assert.equal(r.k, 4, 'the signs of 64 px text are 4 × as big as on a Doksi page (16 px text)');
  assert.equal(r.par, 17 * 4, 'the ¶ is drawn as in Doksi (17 px), grown with the text');
  assert.ok(r.sp >= 2, 'spaces are shown');
  assert.ok(r.devs.some(t => /utána 12 pt/.test(t)) && r.own >= 1, 'a paragraph\'s own space after: orange, as in Doksi ' + JSON.stringify(r.devs));
  assert.ok(r.devs.some(t => /utána 6 pt/.test(t)), 'the box\'s space after: green');
  assert.ok(Math.abs(r.kl - 20 * 4 / 3 / 16) < 0.01, 'the labels grow only up to 20 pt text: ' + r.kl);
  assert.ok(Math.abs(r.label - 10 * 20 * 4 / 3 / 16) < 0.1, 'a label of 64 px text is as big as at 20 pt: ' + r.label);
  // the options menu: text formatting off, formulas highlighted
  await page.click('[data-pop="popMarks"]');
  assert.deepEqual(await page.evaluate(() => [...document.querySelectorAll('#popMarks [data-mk]')].map(c => [c.dataset.mk, c.checked])), [['text', true], ['para', true], ['math', false]]);
  await page.click('#popMarks [data-mk="text"]'); await page.click('#popMarks [data-mk="math"]');
  assert.ok(await until(() => !document.querySelector('#marksLayer .mk-box .mk-sp') && !!document.querySelector('#marksLayer .mk-box .mk-math')), 'no spaces shown, the formula highlighted');
  await page.click('#popMarks [data-mk="text"]'); await page.click('#popMarks [data-mk="math"]');
  await page.keyboard.press('Escape');
  // typing in the box: the paragraph being edited is redrawn at once, filled (selected)
  await page.evaluate(() => { window.mprezi.enterEdit('L'); window.mprezi.editor.commands.setTextSelection(3); });
  await page.keyboard.type(' x');
  assert.ok(await until(() => !!document.querySelector('#marksLayer .mk-box[data-id="L"] .mk-sel')), 'the edited paragraph\'s marks are filled');
  await page.evaluate(() => window.mprezi.exitEdit());
  await page.click('[data-cmd=marks]');
  assert.ok(await until(() => !document.querySelector('#marksLayer .mk-box')), 'the eye mode goes off');
  noErrors('Lektor mód');
});

test('older files: a list item\'s space before / after in the paragraph popup is what Lektor mód shows (2 pt between items)', async () => {
  const li = t => ({ type: 'listItem', content: [{ type: 'paragraph', content: [{ type: 'text', text: t }] }] });
  const d = { type: 'doc', content: [{ type: 'bulletList', content: [li('egy'), li('kettő'), li('három')] }, para('utána').content[0]] };
  await openNoWait(await makeFile(base([{ id: 's1', template: 'ures', anims: [], objects: [box('L', d, { h: 300 })] }])), 'regilista.mprezi');
  assert.ok(await until(() => window.mprezi.doc?.title === 'regilista'));
  if (!await page.evaluate(() => document.querySelector('[data-cmd=marks]').classList.contains('on'))) await page.click('[data-cmd=marks]');
  await page.evaluate(() => { window.mprezi.enterEdit('L'); window.mprezi.editor.commands.setTextSelection(3); });
  assert.ok(await until(() => !!document.querySelector('#marksLayer .mk-box[data-id="L"] .mk-devs')));
  const lektor = await page.evaluate(() => [...document.querySelectorAll('#marksLayer .mk-box[data-id="L"] .mk-devs')].map(e => e.textContent));
  assert.match(lektor[0], /utána 2 pt/, 'Lektor mód: 2 pt after the first item: ' + lektor);
  assert.doesNotMatch(lektor[0], /előtte/);
  await page.evaluate(() => document.querySelector('[data-pop="popPara"]').click()); await page.waitForTimeout(200);
  const pf = await page.evaluate(() => ['spaceBefore', 'spaceAfter'].map(k => +document.querySelector(`#popPara [data-pf="${k}"]`).value));
  assert.deepEqual(pf, [0, 2], 'the popup shows the same');
  await page.keyboard.press('Escape');
  // the list's last item: the box's space after, in both
  await page.evaluate(() => window.mprezi.editor.commands.setTextSelection(20));
  await page.waitForTimeout(300);
  const last = await page.evaluate(() => Math.round(parseFloat(getComputedStyle(document.querySelectorAll('#stage .obj[data-id="L"] li > p')[2]).paddingBottom) * 0.75 * 10) / 10);
  await page.evaluate(() => document.querySelector('[data-pop="popPara"]').click()); await page.waitForTimeout(200);
  assert.equal(await page.evaluate(() => +document.querySelector('#popPara [data-pf="spaceAfter"]').value), last, 'the last item: what is drawn');
  assert.ok(last > 2);
  await page.keyboard.press('Escape');
  await page.evaluate(() => window.mprezi.exitEdit()); await page.click('[data-cmd=marks]');
  noErrors('list spacing in older files');
});

test('text styles: space before / after and "no space between same-style paragraphs" reach the boxes (as Doksi\'s paragraph styles)', async () => {
  const two = { type: 'doc', content: [para('Első').content[0], para('Második').content[0], para('Harmadik').content[0]] };
  await openNoWait(await makeFile({ ...base([{ id: 's1', template: 'ures', anims: [], objects: [box('B', two, { styleRef: 'body' })] }]), version: 5 }), 'stilus.mprezi');
  assert.ok(await until(() => window.mprezi.doc?.title === 'stilus'));
  await page.click('#bTpl');
  assert.ok(await until(() => !!document.querySelector('#props .stsp[data-st="body"][data-sp="spaceAfter"]')), 'the style has its spacing settings');
  await page.evaluate(() => { const i = document.querySelector('#props .stsp[data-st="body"][data-sp="spaceAfter"]'); i.value = '12'; i.dispatchEvent(new Event('change', { bubbles: true })); });
  await page.click('#bTpl');
  await page.waitForTimeout(300);
  const pads = () => page.evaluate(() => [...document.querySelectorAll('#stage .obj[data-id="B"] .ProseMirror > p')].map(p => Math.round(parseFloat(getComputedStyle(p).paddingBottom) * 0.75)));
  assert.deepEqual(await pads(), [12, 12, 0], 'space after every paragraph but the box\'s last');
  await page.click('#bTpl');
  assert.ok(await until(() => !!document.querySelector('#props .stctx[data-st="body"]')));
  await page.click('#props .stctx[data-st="body"]');
  await page.click('#bTpl'); await page.waitForTimeout(300);
  assert.deepEqual(await pads(), [0, 0, 0], 'no space between paragraphs of the same style');
  // a paragraph may say otherwise (the paragraph popup's checkbox)
  await page.evaluate(() => { window.mprezi.enterEdit('B'); window.mprezi.editor.commands.setTextSelection(2); });
  await page.evaluate(() => document.querySelector('[data-pop="popPara"]').click()); await page.waitForTimeout(150);
  assert.equal(await page.evaluate(() => document.querySelector('#popPara [data-pf="ctx"]').checked), true, 'the popup shows the style\'s setting');
  await page.keyboard.press('Escape');
  await page.evaluate(() => window.mprezi.exitEdit());
  noErrors('style spacing');
});

test('typing as in Matekos Doksi: Ctrl/⌘+Shift+Space types a no-break space; punctuation stays with its word, drawn or edited', async () => {
  await openNoWait(await makeFile({ ...base([{ id: 's1', template: 'ures', anims: [], objects: [box('P', para('szó, másik.'))] }]), version: 5 }), 'irasjel.mprezi');
  assert.ok(await until(() => window.mprezi.doc?.title === 'irasjel'));
  await page.waitForTimeout(300);
  assert.equal(await page.evaluate(() => document.querySelectorAll('#stage .obj[data-id="P"] .wj').length), 2, 'a drawn box: a word joiner before , and .');
  await page.evaluate(() => { window.mprezi.enterEdit('P'); window.mprezi.editor.commands.focus('end'); });
  assert.equal(await page.evaluate(() => document.querySelectorAll('#stage .obj[data-id="P"] .wj').length), 2, 'the editor: the same');
  await page.keyboard.press('Control+Shift+Space'); await page.keyboard.type('cm');
  assert.match(await page.evaluate(() => window.mprezi.editor.getText()), / cm$/);
  await page.evaluate(() => window.mprezi.exitEdit());
  noErrors('typing');
});

test('Lektor mód (1.7.1): no report for boxes over each other, paragraph labels on the selected box only, room beside the slide, unchanged duplicates', async () => {
  const two = (id, x, y) => box(id, { type: 'doc', content: [{ type: 'paragraph', attrs: { spaceAfter: 12 }, content: [{ type: 'text', text: 'Egymásra lógó szöveg ' + id }] }, para('második').content[0]] }, { x, y, w: 900 });
  const s1 = { id: 's1', template: 'ures', anims: [], objects: [two('A', 100, 100), two('B', 110, 110)] };
  const s2 = JSON.parse(JSON.stringify(s1).replace(/"(s1|A|B)"/g, '"$1x"'));               // a copy: other ids, nothing else changed
  await openNoWait(await makeFile({ ...base([s1, s2]), version: 5 }), 'lektor2.mprezi');
  assert.ok(await until(() => window.mprezi.doc?.title === 'lektor2'));
  const scaleOff = await page.evaluate(() => document.querySelector('#stageWrap').getBoundingClientRect().width);
  if (!await page.evaluate(() => document.querySelector('[data-cmd=marks]').classList.contains('on'))) await page.click('[data-cmd=marks]');
  assert.ok(await until(() => document.querySelectorAll('#marksLayer .mk-box').length === 2));
  await page.waitForTimeout(500);
  const a = await page.evaluate(() => ({ over: document.querySelectorAll('#marksLayer .mk-over').length, devs: document.querySelectorAll('#marksLayer .mk-devs').length, ind: document.querySelectorAll('#marksLayer .mk-ind').length,
    dup: !!document.querySelector('#marksLayer .mk-dup'), w: document.querySelector('#stageWrap').getBoundingClientRect().width, thumbs: [...document.querySelectorAll('#plist .eyemark')].map(m => m.title) }));
  assert.equal(a.over, 0, 'text boxes over each other are not reported');
  assert.equal(a.devs, 0, 'no paragraph labels on boxes that are not selected');
  assert.equal(a.dup, false, 'the first slide is not a copy');
  assert.ok(a.w < scaleOff * 0.95, `fitting the window leaves room for the labels (${a.w} < ${scaleOff})`);
  assert.ok(a.w > scaleOff * 1280 / (1280 + 190), `the room beside the slide is less than half of 1.7.1's (${a.w} vs ${scaleOff})`);
  assert.equal(a.thumbs.length, 1, 'only the copy has a mark on its thumbnail: ' + JSON.stringify(a.thumbs));
  assert.match(a.thumbs[0], /megkettőzött/);
  await page.evaluate(() => window.mprezi.setSel(['A']));
  assert.ok(await until(() => !!document.querySelector('#marksLayer .mk-box[data-id="A"] .mk-devs') && !document.querySelector('#marksLayer .mk-box[data-id="B"] .mk-devs')), 'the selected box shows its paragraph labels');
  // the labels stand beside the box, inside the visible area (not under the side panels)
  const vis = await page.evaluate(() => { const w = document.querySelector('#work').getBoundingClientRect(); return [...document.querySelectorAll('#marksLayer .mk-devs')].every(d => { const r = d.getBoundingClientRect(); return r.left >= w.left && r.right <= w.right; }); });
  assert.ok(vis, 'the labels are not covered by the panels');
  // the second slide: the same zoom, and it is reported as an unchanged copy until it is changed
  await page.evaluate(() => { window.mprezi.setSel([]); window.mprezi.gotoSlide(1); });
  assert.ok(await until(() => !!document.querySelector('#marksLayer .mk-dup')), 'an unchanged duplicate is reported');
  assert.equal(await page.evaluate(() => document.querySelector('#stageWrap').getBoundingClientRect().width), a.w, 'the same zoom on every slide');
  await page.evaluate(() => { window.mprezi.doc.slides[1].objects[0].x += 40; window.mprezi.commit(); });
  assert.ok(await until(() => !document.querySelector('#marksLayer .mk-dup')), 'a changed copy is not reported');
  await page.click('[data-cmd=marks]');
  await until(w => Math.abs(document.querySelector('#stageWrap').getBoundingClientRect().width - w) < 1, scaleOff);
  assert.equal(await page.evaluate(() => document.querySelector('#stageWrap').getBoundingClientRect().width), scaleOff, 'the eye mode off: the usual fit again');
  noErrors('Lektor 1.7.1');
});

test('a click after the end of a line with a formula puts the cursor at the end, not after the formula', async () => {
  const d = { type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Ha ' }, { type: 'math', attrs: { tex: 'n', display: false } }, { type: 'text', text: ' páros, a négyzete is páros.' }] },
    { type: 'paragraph', content: [{ type: 'text', text: 'vége ' }, { type: 'math', attrs: { tex: 'x^2', display: false } }] }] };
  await openNoWait(await makeFile({ ...base([{ id: 's1', template: 'ures', anims: [], objects: [box('F', d, { w: 900 })] }]), version: 5 }), 'kurzor.mprezi');
  assert.ok(await until(() => window.mprezi.doc?.title === 'kurzor'));
  await page.evaluate(() => window.mprezi.enterEdit('F'));
  assert.ok(await until(() => document.querySelectorAll('#stage .obj[data-id="F"] .math svg').length === 2));
  const at = i => page.evaluate(i => { const p = document.querySelectorAll('#stage .obj[data-id="F"] .ProseMirror p')[i], rg = document.createRange(); rg.selectNodeContents(p);
    const rs = [...rg.getClientRects()].filter(q => q.width > 0), l = rs.reduce((m, q) => q.right > m.right ? q : m, rs[0]); return { x: l.right + 20, y: (p.getBoundingClientRect().top + p.getBoundingClientRect().bottom) / 2 }; }, i);
  const ends = await page.evaluate(() => { const out = []; window.mprezi.editor.state.doc.forEach((n, off) => out.push(off + n.nodeSize - 1)); return out; });
  for (const i of [0, 1]) {
    const q = await at(i); await page.mouse.click(q.x, q.y); await page.waitForTimeout(700);
    assert.equal(await page.evaluate(() => window.mprezi.editor.state.selection.from), ends[i], `paragraph ${i + 1}: the cursor at its end`);
  }
  await page.evaluate(() => window.mprezi.exitEdit());
  noErrors('cursor at the end');
});

test('Ctrl+H / Ctrl+L in an opened text box: superscript / subscript (were switched on and straight off)', async () => {
  await openNoWait(await makeFile({ ...base([{ id: 's1', template: 'ures', anims: [], objects: [box('H', para('x'))] }]), version: 5 }), 'index.mprezi');
  assert.ok(await until(() => window.mprezi.doc?.title === 'index'));
  await page.evaluate(() => { window.mprezi.enterEdit('H'); window.mprezi.editor.commands.focus('end'); });
  await page.keyboard.press('Control+h'); await page.keyboard.type('2');
  await page.keyboard.press('Control+h'); await page.keyboard.press('Control+l'); await page.keyboard.type('i');
  assert.equal(await page.evaluate(() => document.querySelector('#stage .obj[data-id="H"] .ProseMirror p').innerHTML.replace(/<span class="wj[^>]*>.*?<\/span>/g, '')), 'x<sup>2</sup><sub>i</sub>');
  await page.evaluate(() => window.mprezi.exitEdit());
  noErrors('Ctrl+H / Ctrl+L');
});

test('ribbon: search in the "További funkciók" menu (also Ctrl+F); labels level with their icons; "Speciális mezők" before "Szöveg"', async () => {
  await freshDoc('szalag2');
  assert.equal(await page.evaluate(() => document.querySelectorAll('.ribbon [data-pop="popFind"]').length), 0, 'no search button on the ribbon');
  await page.click('[data-pop="popMore"]'); await page.click('#popMore [data-more="find"]');
  assert.ok(await until(() => !document.querySelector('#popFind').hidden && document.activeElement?.id === 'findIn'), 'the menu item opens the search');
  await page.keyboard.press('Escape');
  await page.keyboard.press('Control+f');
  assert.ok(await until(() => !document.querySelector('#popFind').hidden), 'Ctrl+F opens it');
  await page.keyboard.press('Escape');
  assert.equal(await page.evaluate(() => getComputedStyle(document.querySelector('[data-cmd=text] .lbl')).top), '-1.3px');
  await page.click('#bTpl');
  assert.ok(await until(() => !!document.querySelector('[data-pop="popPh"]')?.offsetParent));
  assert.deepEqual(await page.evaluate(() => { const b = document.querySelector('[data-pop="popPh"]'); return [b.textContent, b.nextElementSibling.dataset.cmd]; }), ['Speciális mezők', 'text']);
  await page.click('#bTpl');
  noErrors('ribbon 1.7.1');
});

test('left panel: 27 px beside the slide pictures; template editor: the options as wide as the layout, + without text, the close button follows the panel', async () => {
  await freshDoc('panel');
  const g = await page.evaluate(() => { const sl = document.querySelector('#slides').getBoundingClientRect(), f = document.querySelector('#slides .thumb .frame').getBoundingClientRect(); return [Math.round(f.left - sl.left), Math.round(sl.right - f.right)]; });
  assert.deepEqual(g, [27, 27]);
  await page.click('#bTpl');
  assert.ok(await until(() => !!document.querySelector('#tClose')));
  const gaps = await page.evaluate(() => { const sl = document.querySelector('#slides').getBoundingClientRect();
    return [...document.querySelectorAll('#tlist .frame')].map(f => { const b = f.getBoundingClientRect(); return Math.round(b.left - sl.left) - Math.round(sl.right - b.right); }); });
  assert.ok(gaps.length >= 2 && gaps.every(d => Math.abs(d) <= 1), 'the master and the layouts stand in the middle of the panel: ' + gaps);
  await page.evaluate(() => document.querySelector('#tlist .thumb.layout').click());
  assert.ok(await until(() => !!document.querySelector('.slide-actions.ltray')));
  const t = await page.evaluate(() => { const a = document.querySelector('.slide-actions.ltray').getBoundingClientRect(), f = document.querySelector('#tlist .thumb.cur .frame').getBoundingClientRect(), bs = [...document.querySelectorAll('.slide-actions.ltray .tb')].map(b => b.getBoundingClientRect().top);
    return { l: Math.round(a.left - f.left), r: Math.round(a.right - f.right), text: document.querySelector('#lAdd').textContent, oneRow: bs.every(y => Math.abs(y - bs[0]) < 1) }; });
  assert.deepEqual(t, { l: 0, r: 0, text: '', oneRow: true });
  const closeW = () => page.evaluate(() => [Math.round(document.querySelector('#tClose').getBoundingClientRect().width), Math.round(document.querySelector('#slides').getBoundingClientRect().width)]);
  const [c1, p1] = await closeW();
  const sp = await page.evaluate(() => { const r = document.querySelector('#lsplit').getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; });
  await page.mouse.move(sp.x, sp.y); await page.mouse.down(); await page.mouse.move(sp.x + 120, sp.y, { steps: 5 }); await page.mouse.up();
  const [c2, p2] = await closeW();
  assert.ok(p2 > p1 + 100 && c2 - c1 === p2 - p1, `the close button grows with the panel (${c1}→${c2}, panel ${p1}→${p2})`);
  await page.mouse.move(sp.x + 120, sp.y); await page.mouse.down(); await page.mouse.move(sp.x, sp.y, { steps: 5 }); await page.mouse.up();
  await page.click('#tClose');
  noErrors('panels');
});

test('right-click in a table: "Táblázat törlése" deletes the whole table', async () => {
  await freshDoc('tabla');
  await page.evaluate(() => window.mprezi.addTable(2, 2));
  const id = await page.evaluate(() => window.mprezi.doc.slides[0].objects.find(o => o.type === 'table').id);
  await page.evaluate(id => window.mprezi.enterEdit(id), id);
  assert.ok(await until(id => !!document.querySelector(`#stage .obj[data-id="${id}"] td`), id));
  const c = await page.evaluate(id => { const r = document.querySelector(`#stage .obj[data-id="${id}"] td`).getBoundingClientRect(); return { x: r.left + 10, y: r.top + r.height / 2 }; }, id);
  await page.mouse.click(c.x, c.y); await page.mouse.click(c.x, c.y, { button: 'right' });
  assert.ok(await until(() => [...document.querySelectorAll('.ctxmenu .pitem')].some(b => /Táblázat törlése/.test(b.textContent))), 'the menu has the item');
  await page.evaluate(() => [...document.querySelectorAll('.ctxmenu .pitem')].find(b => /Táblázat törlése/.test(b.textContent)).click());
  assert.ok(await until(() => !window.mprezi.doc.slides[0].objects.some(o => o.type === 'table')), 'the table is gone');
  noErrors('delete table');
});

test('formula editor: only words that stay words are converted, no π from p_i, <= and >=, units as text; the palette changes; MathLive commands draw', async () => {
  await freshDoc('keplet');
  const openEd = async () => { await page.click('[data-cmd=math]'); assert.ok(await until(() => !document.querySelector('#mathDlg').hidden), 'formula editor opened'); };

  const typeIn = async keys => {
    await openEd();
    await page.evaluate(() => { const mf = document.querySelector('#mdField'); mf.value = ''; mf.focus(); });
    await page.waitForTimeout(100);                                      // (the field takes the focus before the first key)
    for (const k of keys) { if (k.startsWith('#')) await page.locator('#mdField').press(k.slice(1)); else await page.locator('#mdField').pressSequentially(k, { delay: 20 }); }
    await page.waitForTimeout(200);
    const v = await page.evaluate(() => document.querySelector('#mdField').value);
    await page.keyboard.press('Escape');
    assert.ok(await until(() => document.querySelector('#mathDlg').hidden), 'formula editor closed');
    return v.replace(/\s+/g, '').replace(/\\operatorname\{\\mathrm\{(\w+)\}\}/g, '\\operatorname{$1}');   // (saved without the \mathrm: primesTeX)
  };
  const rawIn = async keys => { await openEd(); await page.evaluate(() => { const mf = document.querySelector('#mdField'); mf.value = ''; mf.focus(); });
    await page.locator('#mdField').pressSequentially(keys, { delay: 20 }); await page.waitForTimeout(150);
    const v = await page.evaluate(() => document.querySelector('#mdField').value); await page.keyboard.press('Escape'); await until(() => document.querySelector('#mathDlg').hidden); return v; };
  // a letter in an index is no part of a word before it (p_i is no π)
  assert.equal(await typeIn(['p_i']), 'p_{i}');
  assert.equal(await typeIn(['p^i']), 'p^{i}');
  assert.equal(await typeIn(['p', '#Control+l', 'i']), 'p_{i}', 'Ctrl+L: index');
  assert.equal(await typeIn(['p', '#Control+h', 'i']), 'p^{i}', 'Ctrl+H: exponent');
  // only words that stay words: no Greek letters, symbols or structures from typed names
  for (const w of ['pi', 'alpha', 'sqrt', 'NN', 'xx', 'oo']) assert.equal(await typeIn([w]), w, w + ' stays as typed');
  assert.equal(await typeIn(['sinx+cosx']), '\\sinx+\\cosx');
  assert.equal(await typeIn(['tgx']), '\\tgx');
  assert.equal(await typeIn(['dx']), '\\mathrm{d}x', 'no \\differentialD');
  assert.equal(await typeIn(['5cm+3dkg']), '5\\text{cm}+3\\text{dkg}', 'units are upright text, and the typing goes on in math');
  assert.equal(await typeIn(['2dm x']), '2\\text{dm}x');
  assert.equal(await typeIn(['8kg+1mm+2km+5ml']), '8\\text{kg}+1\\text{mm}+2\\text{km}+5\\text{ml}');
  assert.equal(await rawIn('5cm'), '5\\text{ cm}', 'a unit after a space');
  assert.equal(await typeIn(['lnko(a;b)+LNKO']), '\\operatorname{lnko}(a;b)+\\operatorname{LNKO}');
  assert.equal(await typeIn(['lkkt+LKKT+lnx']), '\\operatorname{lkkt}+\\operatorname{LKKT}+\\lnx', 'ln still works (lnko starts with it)');
  // symbols: <= and >= (=> stays)
  assert.equal(await typeIn(['a<=b']), 'a\\leb');
  assert.equal(await typeIn(['a>=b']), 'a\\geb');
  assert.equal(await typeIn(['a=>b']), 'a=>b');
  assert.equal(await typeIn(['a*b']), 'a\\cdotb');
  // the palette: … and ⋯ in Egyéb with the upright text button, named brackets, ° among the Greek letters
  await openEd();
  const tab = async name => { await page.evaluate(n => [...document.querySelectorAll('#mkTabs [data-c]')].find(b => b.textContent.trim() === n).click(), name); await page.waitForTimeout(100);
    return page.evaluate(() => [...document.querySelectorAll('#mkPal .mk[data-i]')].map(b => b.title)); };
  const basics = await tab('Alapok');
  assert.ok(['Kerek zárójel', 'Szögletes zárójel', 'Kapcsos zárójel'].every(t => basics.includes(t)), 'the brackets have names');
  assert.ok(!basics.includes('Pontok') && !basics.includes('Középső pontok'), 'the dots left Alapok');
  const other = await tab('Egyéb');
  assert.ok(other.includes('Pontok') && other.includes('Középső pontok') && other.some(t => /^Szöveg a képletben/.test(t)), 'Egyéb: ' + other);
  assert.equal(await page.evaluate(() => [...document.querySelectorAll('#mkPal .mk[data-i]')].find(b => /^Szöveg a képletben/.test(b.title)).textContent), 'Szöveg');
  assert.ok((await tab('Görög')).includes('Fok'), 'the degree sign among the Greek letters');
  assert.deepEqual(await page.evaluate(() => [...document.querySelectorAll('#mkTabs [data-c]')].map(b => b.textContent.trim()).slice(-2)), ['Mértékegységek', 'Egyéb'], 'the units tab before Egyéb');
  assert.ok(basics.includes('Ezrelék') && basics.some(t => /^Szakaszos tizedes tört/.test(t)));
  const sets = await tab('Halmazok'), logic = await tab('Logika'), geo = await tab('Geometria');
  assert.ok(sets.includes('Nemnegatív valós számok') && sets.includes('Nemnegatív egész számok'));
  assert.ok(logic.includes('Nem következik') && logic.includes('Bizonyítás vége') && logic.includes('Tehát'));
  assert.ok(geo.includes('Nem párhuzamos') && geo.includes('Szög') && !geo.includes('Irányított szög'));
  // a unit button: upright text after a space, and the typing goes on in math
  await page.evaluate(() => { const mf = document.querySelector('#mdField'); mf.value = '2'; mf.focus(); mf.executeCommand('moveToMathfieldEnd'); });
  await tab('Mértékegységek');
  await page.evaluate(() => [...document.querySelectorAll('#mkPal .mk[data-i]')].find(b => b.textContent === 'cm²').click());
  await page.locator('#mdField').pressSequentially('+1', { delay: 20 });
  assert.equal(await page.evaluate(() => document.querySelector('#mdField').value), '2\\text{ cm}^2+1');
  await page.evaluate(() => { const mf = document.querySelector('#mdField'); mf.value = '20'; mf.focus(); mf.executeCommand('moveToMathfieldEnd'); });
  await page.evaluate(() => [...document.querySelectorAll('#mkPal .mk[data-i]')].find(b => b.title === 'Celsius-fok').click());
  await page.locator('#mdField').pressSequentially('+1', { delay: 20 });
  assert.equal(await page.evaluate(() => document.querySelector('#mdField').value), '20\\degree\\text{C}+1', '°C: the degree sign outside the text, no space before it');
  // the upright text button: \text{…} to type into
  await page.evaluate(() => { const mf = document.querySelector('#mdField'); mf.value = ''; mf.focus(); });
  await tab('Egyéb');
  await page.evaluate(() => [...document.querySelectorAll('#mkPal .mk[data-i]')].find(b => /^Szöveg a képletben/.test(b.title)).click());
  await page.locator('#mdField').pressSequentially('ha sin x', { delay: 20 });
  await page.locator('#mdField').press('ArrowRight');                  // at the end: back to the formula
  await page.locator('#mdField').pressSequentially('+sinx', { delay: 20 });
  assert.equal(await page.evaluate(() => document.querySelector('#mdField').value.replace(/\s+(?=[\\+])/g, '')), '\\text{ha sin x}+\\sin x', 'no conversions in the text; → leaves it');
  await page.keyboard.press('Escape');
  await until(() => document.querySelector('#mathDlg').hidden);
  // formulas saved with MathLive's own commands draw (no red TeX)
  const doc = { type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'math', attrs: { tex: String.raw`\imaginaryI^2+\exponentialE^x+\int x\,\differentialD x+\differencedelta y`, display: false, wrap: true } }, { type: 'math', attrs: { tex: String.raw`20\degree\text{C}`, display: false, wrap: true } }, { type: 'math', attrs: { tex: String.raw`2\text{ \degree C}`, display: false, wrap: true } }, { type: 'math', attrs: { tex: String.raw`\angle A+\measuredangle B`, display: false, wrap: true } }] }] };
  await openNoWait(await makeFile(base([{ id: 's1', template: 'ures', anims: [], objects: [box('m', doc)] }])), 'mlparancs.mprezi');
  assert.ok(await until(() => window.mprezi.doc?.title === 'mlparancs'));
  assert.ok(await until(() => { const m = [...document.querySelectorAll('#stage .math')]; return m.length === 4 && m.every(x => x.querySelector('svg')); }), 'drawn');
  assert.equal(await page.evaluate(() => document.querySelectorAll('#stage .math .merr, #stage .math [data-mjx-error]').length), 0, 'no red TeX');
  const ang = await page.evaluate(() => { const m = [...document.querySelectorAll('#stage .math')].pop(); return ['2220', '2221', '2222'].map(c => m.querySelectorAll(`[data-c="${c}"]`).length); });
  assert.deepEqual(ang, [0, 0, 2], 'an angle is always drawn as ∢');
  noErrors('formula editor 1.7.3');
});

test('e and i are always italic (palette, pasted TeX, older formulas); a newer version: the update item is light red; links to the latest release', async () => {
  await freshDoc('ei');
  const openEd = async () => { await page.click('[data-cmd=math]'); assert.ok(await until(() => !document.querySelector('#mathDlg').hidden), 'formula editor opened'); };
  await page.evaluate(() => { const s = window.mprezi.doc.slides[0]; s.objects = [{ id: 'ei', type: 'text', x: 100, y: 100, w: 800, h: 200, rot: 0, size: 32, color: '#000', align: 'left', doc: { type: 'doc', content: [{ type: 'paragraph' }] } }]; window.mprezi.commit(); window.mprezi.enterEdit('ei'); });
  assert.ok(await until(() => !!window.mprezi.editor));
  await page.evaluate(() => { window.__ed = () => window.mprezi.editor; });

  // the palette's e
  await openEd();
  await page.evaluate(() => { const mf = document.querySelector('#mdField'); mf.value = ''; mf.focus(); [...document.querySelectorAll('#mkTabs [data-c]')].find(b => b.textContent.trim() === 'Függvények').click(); [...document.querySelectorAll('#mkPal .mk[data-i]')].find(b => b.title === 'Euler-szám').click(); });
  assert.equal(await page.evaluate(() => document.querySelector('#mdField').value), 'e', 'Euler-szám: a plain e');
  await page.keyboard.press('Escape'); await until(() => document.querySelector('#mathDlg').hidden);
  // pasted TeX is corrected: a copied formula (HTML) and $…$ text
  const texs = () => page.evaluate(() => { const r = []; window.__ed().state.doc.descendants(n => { if (n.type.name === 'math') r.push(n.attrs.tex); }); return r; });
  await page.evaluate(() => { window.__ed().commands.setContent({ type: 'doc', content: [{ type: 'paragraph' }] }); window.__ed().commands.focus('end'); window.__ed().commands.insertContent('<p>x <span class="math" data-tex="\\mathrm{e}^{\\mathrm{i}x}">$\\mathrm{e}^{\\mathrm{i}x}$</span></p>'); });
  assert.deepEqual(await texs(), ['e^{ix}'], 'a pasted formula');
  await page.evaluate(() => { window.__ed().commands.setContent({ type: 'doc', content: [{ type: 'paragraph' }] }); window.__ed().commands.focus('end');
    const dt = new DataTransfer(); dt.setData('text/plain', 'Euler: $\\mathrm{e}^{\\mathrm{i}\\pi}+1=0$'); window.__ed().view.dom.dispatchEvent(new ClipboardEvent('paste', { clipboardData: dt, bubbles: true, cancelable: true })); });
  assert.ok(await until(() => { let t = null; window.__ed().state.doc.descendants(n => { if (n.type.name === 'math') t = n.attrs.tex; }); return t === 'e^{i\\pi}+1=0'; }), 'pasted $…$ text: ' + JSON.stringify(await texs()));
  // drawn: \mathrm{e} and \mathrm{i} (older files) look exactly like e and i
  await page.evaluate(() => window.__ed().commands.setContent({ type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'math', attrs: { tex: '\\mathrm{e}+\\mathrm{i}', display: false, wrap: true } }, { type: 'text', text: ' ' }, { type: 'math', attrs: { tex: 'e+i', display: false, wrap: true } }] }] }));
  assert.ok(await until(() => { const m = [...window.__ed().view.dom.querySelectorAll('.math')]; return m.length === 2 && m.every(x => x.querySelector('svg')); }));
  const glyphs = await page.evaluate(() => [...window.__ed().view.dom.querySelectorAll('.math')].map(m => [...m.querySelectorAll('[data-c]')].map(g => g.getAttribute('data-c')).join(' ')));
  assert.equal(glyphs[0], glyphs[1], 'the same italic letters: ' + glyphs);
  // a newer version: "Frissítések keresése" is light red, and the links lead to the latest release
  await page.route('https://raw.githubusercontent.com/mr-kardos/teszt/update.json*', r => r.fulfill({ contentType: 'application/json', body: JSON.stringify({ version: '99.0.0', message: 'Új verzió', url: 'https://example.com/' }) }));
  await page.evaluate(() => { window.__opened = []; window.open = u => { window.__opened.push(u); return null; }; });
  assert.equal(await page.evaluate(() => window.mprezi.runUpdateCheck('https://raw.githubusercontent.com/mr-kardos/teszt/update.json')), true);
  const fu = await page.evaluate(() => { const b = document.querySelector('#fUpdates'), cs = getComputedStyle(b), acc = getComputedStyle(document.documentElement).getPropertyValue('--accent').trim();
    const probe = document.createElement('i'); probe.style.color = acc; document.body.appendChild(probe); const accRgb = getComputedStyle(probe).color; probe.remove();
    return { cls: b.classList.contains('has-update'), bg: cs.backgroundColor, acc: accRgb, hint: document.querySelector('#fVer').textContent }; });
  assert.ok(fu.cls && fu.bg === fu.acc, 'light red: ' + JSON.stringify(fu));
  assert.equal(fu.hint, 'új: v99.0.0');
  await page.evaluate(() => document.querySelector('#updGo').click());          // a link to another site: the app's own page instead
  await page.evaluate(() => document.querySelector('#fUpdates').click());
  assert.ok(await until(() => window.__opened.length === 2));
  assert.deepEqual(await page.evaluate(() => window.__opened), ['https://github.com/mr-kardos/matekos-prezi/releases/latest', 'https://github.com/mr-kardos/matekos-prezi/releases/latest']);
  await page.unroute('https://raw.githubusercontent.com/mr-kardos/teszt/update.json*');
  await page.evaluate(() => window.mprezi.exitEdit());
  noErrors('e, i, updates');
});
