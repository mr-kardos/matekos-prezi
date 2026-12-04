// Files from outside are checked before use (src/prezi/sanitize.js): real files pass unchanged, markup in values
// that end up in the page's HTML is removed.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import path from 'node:path';
import JSZip from 'jszip';
import { cleanDoc, cleanMedia, safeCss } from '../src/prezi/sanitize.js';

const dir = path.join(path.dirname(new URL(import.meta.url).pathname.replace(/^\/(\w:)/, '$1')), '..', 'src', 'presets');
const files = [...readdirSync(dir).filter(f => f.endsWith('.mprezi')).map(f => path.join(dir, f)),
  ...(process.env.MPREZI_COMPAT || '').split(path.delimiter).filter(Boolean)];

test('presentations the app wrote pass unchanged', async () => {
  for (const f of files) {
    const m = JSON.parse(await (await JSZip.loadAsync(readFileSync(f))).file('manifest.json').async('string'));
    const before = JSON.stringify(m), report = { n: 0 };
    cleanDoc(m, report);
    assert.equal(report.n, 0, path.basename(f));
    assert.equal(JSON.stringify(m), before, path.basename(f));
  }
});

test('every colour the app writes is accepted', () => {
  for (const c of ['#fff', '#DA291C', '#da291c80', 'rgb(1, 2, 3)', 'rgba(0,0,0,.5)', 'transparent', 'none', 'red', 'currentColor']) assert.ok(safeCss(c), c);
  for (const c of ['#fff" onload="x', 'red;background:url(x)', '<img>', "a'b", 'url(javascript:x)', 'x'.repeat(65)]) assert.ok(!safeCss(c), c);
});

test('markup in a shared file is removed, the rest is kept', () => {
  const evil = 'x"/><img src=x onerror="alert(1)">';
  const d = {
    format: 'mprezi', version: 4, colors: ['#ff0000', evil],
    styles: { title: { size: 40, color: evil, font: 'a"><script>', line: '1.5' } },
    master: { background: '"><img', bgColor: evil, objects: [] },
    templates: { 'k"><b>': { name: 'L', background: null, bgColor: '#fff', objects: [{ id: 'p1', type: 'text', x: 1, y: 2, w: 3, h: 4, color: evil }] } },
    slides: [{ id: 's1', template: 'k"><b>', anims: [{ id: 'a1', target: 'o"1', dur: '300', delay: 'x"' }], objects: [
      { id: 'o"1', type: 'shape', shape: 'rect', x: '10', y: 20, w: 30, h: 40, fill: evil, stroke: '#000', fillOpacity: '1"><img', media: '../x' },
      { id: 'g1', type: 'group', children: [{ id: 'c<1', type: 'text', x: 0, y: 0, w: 1, h: 1, doc: { type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'ok', marks: [{ type: 'textStyle', attrs: { color: evil } }] }] }] } }] }
    ] }],
    comments: 'nope'
  };
  const report = { n: 0 };
  cleanDoc(d, report);
  const s = JSON.stringify(d);
  assert.ok(!/[<>]|onerror|"\/>/.test(s.replace(/\\"/g, '')), 'no markup left: ' + s);
  assert.ok(report.n > 0);
  assert.deepEqual(d.colors, ['#ff0000']);
  const sl = d.slides[0], shape = sl.objects[0];
  assert.equal(shape.x, 10, 'a number written as text is kept');
  assert.equal(shape.stroke, '#000', 'safe colours are kept');
  assert.equal(shape.fill, undefined); assert.equal(shape.fillOpacity, undefined); assert.equal(shape.media, undefined);
  assert.equal(sl.anims[0].target, shape.id, 'the animation follows the new id');
  assert.equal(sl.anims[0].dur, 300); assert.equal(sl.anims[0].delay, undefined);
  assert.equal(Object.keys(d.templates).length, 1); assert.equal(sl.template, Object.keys(d.templates)[0], 'the slide follows its layout');
  assert.equal(d.master.background, null);
  assert.deepEqual(d.comments, []);
  assert.equal(sl.objects[1].children[0].doc.content[0].content[0].text, 'ok', 'text is kept');
});

test('media must be base64 data URLs with plain keys', () => {
  const ok = 'data:image/png;base64,iVBORw0KGgo=';
  assert.deepEqual(cleanMedia({ a1: ok, 'b"x': ok, c: 'javascript:alert(1)', d: 'data:image/png;base64,AA" onerror="x' }), { a1: ok });
});
