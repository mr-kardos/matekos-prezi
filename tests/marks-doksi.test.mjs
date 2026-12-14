// The Lektor mód tests of Matekos Doksi (its tests/marks-pagination.test.mjs, the marks.js part), run on Prezi's copy of
// the marks module (src/marks.js). Prezi's own additions (signs grown with the text, labels kept on the slide) are
// checked in tests/app.e2e.mjs.
import test, { after } from 'node:test';
import assert from 'node:assert/strict';
import { JSDOM } from 'jsdom';
import { createServer } from 'vite';

const dom = new JSDOM('<!doctype html><body><div id="stack"></div><div id="layer"></div><div id="host"></div></body>', { pretendToBeVisual: true });
for (const k of ['window', 'document', 'Node', 'Element', 'HTMLElement', 'MutationObserver', 'getComputedStyle', 'DOMParser', 'NodeFilter', 'requestAnimationFrame', 'cancelAnimationFrame', 'InputEvent', 'KeyboardEvent', 'ClipboardEvent', 'Range', 'Selection', 'CSS', 'Event', 'CustomEvent']) {
  if (dom.window[k]) globalThis[k] = dom.window[k];
}
Object.defineProperty(globalThis, 'navigator', { value: dom.window.navigator, configurable: true });

const server = await createServer({ server: { middlewareMode: true }, appType: 'custom', logLevel: 'silent' });
after(() => server.close());

const { drawMarks, updateBlockMarks, firstLineBox } = await server.ssrLoadModule('/src/marks.js');

const rect = (left, top, width, height) => ({
  left, top, right: left + width, bottom: top + height, width, height, x: left, y: top, toJSON() {}
});

test('marks.js escapes font-family labels to prevent DOM XSS in Lektor mód', () => {
  const stack = document.getElementById('stack');
  const layer = document.getElementById('layer');
  const edDom = document.createElement('div');
  const p = document.createElement('p');
  const sp = document.createElement('span');
  sp.style.fontFamily = 'EvilFont';
  sp.textContent = 'teszt';
  p.appendChild(sp);
  edDom.appendChild(p);
  stack.getBoundingClientRect = () => rect(0, 0, 800, 1100);
  edDom.getBoundingClientRect = () => rect(50, 50, 600, 900);
  p.getBoundingClientRect = () => rect(50, 50, 600, 24);
  sp.getClientRects = () => [rect(50, 50, 40, 20)];
  Range.prototype.getClientRects = () => [rect(50, 50, 40, 20)];
  Range.prototype.getBoundingClientRect = () => rect(50, 50, 40, 20);

  drawMarks(
    layer, edDom, stack, 1,
    { p: { size: 12, line: 1.25, letter: 0, spaceBefore: 0, spaceAfter: 0 } },
    () => '<img src=x onerror=alert(1)>',
    false,
    { text: true, para: false, math: false }
  );

  assert.equal(layer.querySelector('img'), null, 'no injected <img> element');
  assert.ok(layer.textContent.includes('<img src=x onerror=alert(1)>'), 'payload rendered harmlessly as text');
});

test('marks.js positions ¶ accurately at non-100% zoom on empty indented paragraphs and empty list items', () => {
  const stack = document.getElementById('stack');
  const layer = document.getElementById('layer');
  const edDom = document.createElement('div');
  const p = document.createElement('p');
  p.style.paddingLeft = '20px';
  p.style.textIndent = '10px';
  p.style.paddingTop = '6px';
  p.style.lineHeight = '20px';
  edDom.appendChild(p);
  document.body.appendChild(edDom);

  const scale = 0.5;
  stack.getBoundingClientRect = () => rect(0, 0, 400, 550);
  edDom.getBoundingClientRect = () => rect(50, 50, 300, 450);
  p.getBoundingClientRect = () => rect(50, 50, 300, 12);
  Range.prototype.getClientRects = () => [];

  drawMarks(layer, edDom, stack, scale, null, f => f, true, { text: true, para: false, math: false });
  edDom.remove();
  const par = layer.querySelector('.mk-par');
  assert.ok(par);
  // X(50) = 100, plus unscaled paddingLeft(20) + textIndent(10) = 130 (NOT X(50+30) = 160)
  assert.equal(parseFloat(par.style.left), 130);
  // Y(50) = 100, plus unscaled paddingTop(6) + lineHeight/2(10) = 116
  assert.equal(parseFloat(par.style.top), 116);
});

test('marks.js renders hanging indent label-only on 1 line, line-2 dashed on multiline, and left-indent on line 1 when both set', () => {
  const stack = document.getElementById('stack');
  const layer = document.getElementById('layer');
  const runHang = ({ ml = 0, hangPx = 38, lineRects }) => {
    const edDom = document.createElement('div');
    const p = document.createElement('p');
    p.textContent = 'Teszt szöveg';
    if (ml) p.style.marginLeft = ml + 'px';
    p.style.paddingLeft = hangPx + 'px';
    p.style.textIndent = -hangPx + 'px';
    p.style.lineHeight = '20px';
    edDom.appendChild(p);
    document.body.appendChild(edDom);
    stack.getBoundingClientRect = () => rect(0, 0, 800, 1100);
    edDom.getBoundingClientRect = () => rect(100, 50, 600, 900);
    p.getBoundingClientRect = () => rect(100 + ml, 50, 600 - ml, lineRects.length * 20);
    const orig = Range.prototype.getClientRects;
    Range.prototype.getClientRects = () => lineRects;
    drawMarks(layer, edDom, stack, 1, null, f => f, true, { text: false, para: true, math: false });
    Range.prototype.getClientRects = orig;
    edDom.remove();
    return [...layer.querySelectorAll('.mk-ind')].map(el => ({
      cls: el.className,
      left: parseFloat(el.style.left),
      top: parseFloat(el.style.top),
      width: parseFloat(el.style.width),
      label: el.querySelector('i')?.textContent || ''
    }));
  };

  // 1-line hanging paragraph with leftIndent = 0 -> label only (.noline), width 0, no dashed line
  const oneLine = runHang({ ml: 0, hangPx: 38, lineRects: [rect(100, 50, 120, 20)] });
  assert.equal(oneLine.length, 1);
  assert.ok(oneLine[0].cls.includes('noline'), '1-line hanging has .noline class');
  assert.equal(oneLine[0].width, 0, '1-line hanging has 0px dashed width');
  assert.match(oneLine[0].label, /^függő /);

  // Multiline hanging paragraph with leftIndent = 0 -> label + dashed line on line 2 ONLY (top = 80)
  const multi = runHang({ ml: 0, hangPx: 38, lineRects: [rect(100, 50, 500, 20), rect(138, 70, 400, 20), rect(138, 90, 200, 20)] });
  assert.equal(multi.length, 1, 'multiline hanging draws only on line 2, not line 1 or 3');
  assert.ok(!multi[0].cls.includes('noline'), 'multiline hanging draws dashed line');
  assert.equal(multi[0].left, 100);
  assert.equal(multi[0].top, 80, 'positioned at line 2 midpoint');
  assert.equal(multi[0].width, 38);
  assert.match(multi[0].label, /^függő /);

  // Multiline hanging paragraph with leftIndent > 0 -> left indent on line 1 (top = 60), hanging on line 2 (top = 80)
  const both = runHang({ ml: 40, hangPx: 38, lineRects: [rect(140, 50, 460, 20), rect(178, 70, 360, 20)] });
  assert.equal(both.length, 2);
  const leftInd = both.find(x => x.label.startsWith('behúzás'));
  const hangInd = both.find(x => x.label.startsWith('függő'));
  assert.ok(leftInd && hangInd);
  assert.equal(leftInd.top, 60, 'left indent on line 1');
  assert.equal(leftInd.left, 100);
  assert.equal(leftInd.width, 40);
  assert.equal(hangInd.top, 80, 'hanging indent on line 2');
  assert.equal(hangInd.left, 140);
  assert.equal(hangInd.width, 38);
});

test('marks.js applies selected fill (.sel), orange diff (.diff) for non-0.8cm indents, and ignores pinned image anchors', () => {
  const stack = document.getElementById('stack');
  const layer = document.getElementById('layer');
  const edDom = document.createElement('div');
  const CM = 96 / 2.54;
  const p1 = document.createElement('p');
  p1.style.marginLeft = (0.8 * CM).toFixed(2) + 'px';   // 0.8 cm -> green (no .diff)
  p1.style.lineHeight = '20px';
  const pinnedImg = document.createElement('span');
  pinnedImg.className = 'imgw pinned';
  p1.appendChild(pinnedImg);
  const t1 = document.createTextNode('Első bekezdés');
  p1.appendChild(t1);

  const p2 = document.createElement('p');
  p2.style.marginLeft = (1.2 * CM).toFixed(2) + 'px';   // 1.2 cm != 0.8 cm -> orange (.diff)
  p2.style.lineHeight = '20px';
  p2.setAttribute('data-lh', '1.5');                    // differs from template 1.25 -> .mk-dev
  p2.textContent = 'Második bekezdés';

  edDom.append(p1, p2);
  document.body.appendChild(edDom);
  stack.getBoundingClientRect = () => rect(0, 0, 800, 1100);
  edDom.getBoundingClientRect = () => rect(100, 50, 600, 900);
  p1.getBoundingClientRect = () => rect(130, 50, 570, 20);
  p2.getBoundingClientRect = () => rect(145, 200, 555, 20);
  const origSelect = Range.prototype.selectNode;
  const origRects = Range.prototype.getClientRects;
  let lastNode = null;
  Range.prototype.selectNode = function (n) { lastNode = n; };
  Range.prototype.getClientRects = () => {
    if (lastNode === pinnedImg) return [rect(300, 400, 100, 100)]; // pinned far below p1!
    if (lastNode === t1) return [rect(130, 50, 200, 20)];
    return [rect(145, 200, 200, 20)];
  };

  drawMarks(
    layer, edDom, stack, 1,
    { p: { size: 12, line: 1.25, letter: 0, spaceBefore: 0, spaceAfter: 0, indentLeft: 0, indentRight: 0, firstLine: 0 } },
    f => f, false, { text: true, para: true, math: false },
    new Set([p2])
  );
  Range.prototype.selectNode = origSelect;
  Range.prototype.getClientRects = origRects;
  edDom.remove();

  const inds = [...layer.querySelectorAll('.mk-ind')];
  assert.equal(inds.length, 2);
  // p1: pinned image at y=400 must NOT pull p1's indent label away from y=60
  assert.equal(parseFloat(inds[0].style.top), 60, 'pinned image anchor does not shift indent label to wrong paragraph');
  assert.ok(!inds[0].classList.contains('diff'), '0.8 cm left indent is not marked orange (.diff)');
  assert.ok(!inds[0].classList.contains('mk-sel'), 'unselected paragraph label does not have .mk-sel');
  // p2: 1.2 cm left indent is marked .diff (orange) and .mk-sel (filled)
  assert.equal(parseFloat(inds[1].style.top), 210);
  assert.ok(inds[1].classList.contains('diff'), 'non-0.8 cm left indent is marked orange (.diff)');
  assert.ok(inds[1].classList.contains('mk-sel'), 'selected paragraph label has .mk-sel');
  const devs = layer.querySelector('.mk-devs');
  assert.ok(devs && devs.classList.contains('mk-sel'), 'selected paragraph deviation badge has .mk-sel');
});

test('marks.js aligns .mk-devs to first line, pushes right/left labels inward beside wrapped images, and supports incremental updateBlockMarks', () => {
  const stack = document.getElementById('stack');
  const layer = document.getElementById('layer');
  const edDom = document.createElement('div');

  // Paragraph 1: spaceBefore (paddingTop=24px) + right-side pin-sp (width=160px overlapping line 1)
  const p1 = document.createElement('p');
  p1.style.paddingTop = '24px';
  p1.style.lineHeight = '20px';
  p1.style.marginRight = '30px';
  p1.setAttribute('data-lh', '1.5');
  const pinR = document.createElement('span');
  pinR.className = 'pin-sp';
  pinR.style.cssText = 'float:right;width:160px;height:60px;';
  const t1 = document.createTextNode('Első sor szöveg');
  p1.append(pinR, t1);

  // Paragraph 2: normal paragraph with left-side pin-sp (width=120px) and left indent 40px
  const p2 = document.createElement('p');
  p2.style.marginLeft = '40px';
  p2.style.lineHeight = '20px';
  const pinL = document.createElement('span');
  pinL.className = 'pin-sp';
  pinL.style.cssText = 'float:left;width:120px;height:60px;';
  const t2 = document.createTextNode('Második sor');
  p2.append(pinL, t2);

  edDom.append(p1, p2);
  document.body.appendChild(edDom);

  stack.getBoundingClientRect = () => rect(0, 0, 800, 1100);
  edDom.getBoundingClientRect = () => rect(100, 50, 600, 900);
  // p1 box starts at y=50 (paddingTop=24 -> first line at y=74..94, midpoint=84); right edge = 670 (marginRight=30)
  p1.getBoundingClientRect = () => rect(100, 50, 570, 64);
  pinR.getBoundingClientRect = () => rect(510, 74, 160, 60); // 670 - 510 = 160px right wrap
  // p2 box starts at y=160, left=140 (marginLeft=40), pinL at 140..260 (120px left wrap)
  p2.getBoundingClientRect = () => rect(140, 160, 560, 20);
  pinL.getBoundingClientRect = () => rect(140, 160, 120, 60);

  const origSelect = Range.prototype.selectNode;
  const origRects = Range.prototype.getClientRects;
  const origSetStart = Range.prototype.setStart;
  const origSetEnd = Range.prototype.setEnd;
  const origBCR = Range.prototype.getBoundingClientRect;
  let lastNode = null;
  Range.prototype.selectNode = function (n) { lastNode = n; };
  Range.prototype.getClientRects = () => {
    if (lastNode === t1) return [rect(100, 74, 240, 20)];
    if (lastNode === t2) return [rect(260, 160, 180, 20)];
    return [];
  };
  Range.prototype.setStart = function (n, o) { lastNode = n; this._off = o; };
  Range.prototype.setEnd = function () {};
  Range.prototype.getBoundingClientRect = function () {
    if (lastNode === t1) return rect(140 + (this._off || 0) * 6, 74, 5, 20);
    if (lastNode === t2) return rect(280 + (this._off || 0) * 6, 160, 5, 20);
    return rect(0, 0, 0, 0);
  };

  try {
    // firstLineBox skips .pin-sp and returns t1's actual first line rect (y=74, h=20)
    const fl1 = firstLineBox(p1);
    assert.equal(fl1.top, 74, 'firstLineBox measures first content line below paddingTop and skips .pin-sp');

    const styles = { p: { size: 12, line: 1.25, letter: 0, spaceBefore: 0, spaceAfter: 0, indentLeft: 0, indentRight: 0, firstLine: 0 } };
    drawMarks(layer, edDom, stack, 1, styles, f => f, false, { text: true, para: true, math: false }, new Set([p1]));

    // 1. .mk-devs vertically aligned to first line midpoint (74 + 10 = 84), NOT br.top + 1 (51)!
    const devs = layer.querySelector('.mk-devs');
    assert.ok(devs, '.mk-devs rendered');
    assert.equal(parseFloat(devs.style.top), 84, '.mk-devs top aligned to first-line midpoint (84), not br.top (50)');
    // 2. .mk-devs pushed inward by right wrap (br.right=670 - wrapR=160 + 22 = 532)
    assert.equal(parseFloat(devs.style.left), 532, '.mk-devs pushed inward by 160px right wrap');

    // 3. .mk-ind.rgt also pushed inward by right wrap (670 - 160 = 510)
    const rgt = layer.querySelector('.mk-ind.rgt');
    assert.ok(rgt, '.mk-ind.rgt rendered');
    assert.equal(parseFloat(rgt.style.left), 510, '.mk-ind.rgt pushed inward by 160px right wrap');
    assert.equal(parseFloat(rgt.style.top), 84, '.mk-ind.rgt aligned to first line midpoint');

    // 4. .mk-ind.lft pushed inward by left wrap (br.left=140 - ml=40 + wrapL=120 = 220)
    const lft = layer.querySelector('.mk-ind.lft');
    assert.ok(lft, '.mk-ind.lft rendered');
    assert.equal(parseFloat(lft.style.left), 220, '.mk-ind.lft pushed inward by 120px left wrap');

    // 5. Incremental updateBlockMarks updates only p1 when p1 text changes without height shift
    const beforeSp = layer.querySelectorAll('.mk-sp').length; // 2 in p1 + 1 in p2 = 3
    assert.equal(beforeSp, 3);
    t1.data = 'Első sor új szöveg'; // now 3 spaces in p1
    const res1 = updateBlockMarks(layer, p1, edDom, stack, 1, styles, f => f, false, { text: true, para: true, math: false }, true);
    assert.deepEqual(res1, { updated: true, layoutShifted: false }, 'in-line edit updates incrementally with layoutShifted=false');
    assert.equal(layer.querySelectorAll('.mk-sp').length, 4, 'new space dot rendered immediately in p1 while keeping p2 intact');

    // 6. When p1 height changes, updateBlockMarks still updates p1 immediately and reports layoutShifted=true
    p1.getBoundingClientRect = () => rect(100, 50, 570, 84);
    const res2 = updateBlockMarks(layer, p1, edDom, stack, 1, styles, f => f, false, { text: true, para: true, math: false }, true);
    assert.deepEqual(res2, { updated: true, layoutShifted: true }, 'height change reports layoutShifted=true for deferred full sync');
  } finally {
    Range.prototype.selectNode = origSelect;
    Range.prototype.getClientRects = origRects;
    Range.prototype.setStart = origSetStart;
    Range.prototype.setEnd = origSetEnd;
    Range.prototype.getBoundingClientRect = origBCR;
    edDom.remove();
  }
});
