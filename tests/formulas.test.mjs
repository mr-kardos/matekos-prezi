// Formulas coming in and going out, run without a browser window – the formula tests of Matekos Doksi (its
// tests/formulas.test.mjs; Prezi has no pages, so the page layout test is left out): Hungarian TeX error messages,
// pasted TeX environments / MathML / Word equations, numbering started again, the formula engine's fixes.
import test, { after } from 'node:test';
import assert from 'node:assert/strict';
import { JSDOM } from 'jsdom';
import { createServer } from 'vite';

const dom = new JSDOM('<!doctype html><body><div id="host"></div></body>', { pretendToBeVisual: true, url: 'http://localhost/' });
for (const k of ['window', 'document', 'Node', 'Element', 'HTMLElement', 'MutationObserver', 'getComputedStyle', 'DOMParser', 'NodeFilter', 'requestAnimationFrame', 'cancelAnimationFrame', 'InputEvent', 'KeyboardEvent', 'ClipboardEvent', 'Range', 'Selection', 'CSS', 'Event', 'CustomEvent', 'localStorage']) { if (dom.window[k]) globalThis[k] = dom.window[k]; }
globalThis.addEventListener = dom.window.addEventListener.bind(dom.window);
globalThis.removeEventListener = dom.window.removeEventListener.bind(dom.window);
Object.defineProperty(globalThis, 'navigator', { value: dom.window.navigator, configurable: true });
const server = await createServer({
  server: { middlewareMode: true },
  appType: 'custom',
  logLevel: 'silent',
  ssr: { noExternal: ['mathlive'] },
  plugins: [{
    name: 'mock-mathlive-for-jsdom',
    enforce: 'pre',
    resolveId(id) { if (id === 'mathlive') return '\0mock-mathlive'; },
    load(id) { if (id === '\0mock-mathlive') return 'export class MathfieldElement {}'; }
  }]
});
after(() => server.close());
const { hunTexError, autoFences, adjustTallSvgs, balanceOperatorBreaks, freezeBreakSpaces, primesTeX, boldCells, hun, nextRowTeX, topLevelEq, mjConfig, fixFontGlyphs } = await server.ssrLoadModule('/src/math.js');
const { cleanPastedHTML, joinPastedTeX, mathmlToTeX, wordEquationToTeX } = await server.ssrLoadModule('/src/prezi/paste.js');
const X = await server.ssrLoadModule('/src/editor/extensions.js');
const { trimTrailingSpace } = await server.ssrLoadModule('/src/tabs.js');
const { openMathEditor, isMathEditorOpen, applyMathEditor, texSyntaxError } = await server.ssrLoadModule('/src/mathEditor.js');
const { Editor } = await server.ssrLoadModule('@tiptap/core');
const { default: StarterKit } = await server.ssrLoadModule('@tiptap/starter-kit');
const { ListItem } = await server.ssrLoadModule('@tiptap/extension-list');

const B = '\\';

test('TeX errors are explained in Hungarian (and an unknown one keeps its own words)', () => {
  assert.equal(hunTexError('Missing close brace'), 'Hibás képlet: hiányzik egy záró kapcsos zárójel: }');
  assert.equal(hunTexError(`Undefined control sequence ${B}frak`), `Hibás képlet: ismeretlen parancs: ${B}frak`);
  assert.equal(hunTexError(`Missing ${B}end{cases}`), `Hibás képlet: hiányzik a lezárás: ${B}end{cases}`);
  assert.equal(hunTexError('Double exponent: use braces to clarify'), 'Hibás képlet: két kitevő egymás után – tedd kapcsos zárójelbe: x^{a^b}');
  assert.equal(hunTexError('Something new'), 'Hibás képlet: Something new');
  assert.equal(hunTexError(''), 'Hibás képlet');
});

test('pasted plain text: an environment or $$…$$ over several lines stays one formula', () => {
  assert.equal(joinPastedTeX(`Rendszer:\n${B}begin{align}\nx+y&=5${B}${B}\nx-y&=1\n${B}end{align}\nvége`), `Rendszer:\n${B}begin{align} x+y&=5${B}${B} x-y&=1 ${B}end{align}\nvége`);
  assert.equal(joinPastedTeX('$$a+\nb$$ és\n\n$$c$$'), '$$a+ b$$ és\n\n$$c$$');
  assert.equal(joinPastedTeX('ár: 5$\n\nés 10$'), 'ár: 5$\n\nés 10$');            // never across an empty line
});

test('LaTeX document environments become formulas of their own (no numbers, no labels)', () => {
  assert.equal(X.envToTeX('align', `x&=1 ${B}label{a}${B}${B} y&=2${B}nonumber`), `${B}begin{aligned}x&=1 ${B}${B} y&=2${B}end{aligned}`);
  assert.equal(X.envToTeX('align*', 'x&=1'), `${B}begin{aligned}x&=1${B}end{aligned}`);
  assert.equal(X.envToTeX('gather', `a${B}${B}b`), `${B}begin{gathered}a${B}${B}b${B}end{gathered}`);
  assert.equal(X.envToTeX('equation', `E=mc^2 ${B}tag{1}`), 'E=mc^2');
  assert.equal(X.envToTeX('cases', `1 & x>0${B}${B} 0`), `${B}begin{cases}1 & x>0${B}${B} 0${B}end{cases}`);
});

test('MathML from web pages: its TeX annotation, or converted', () => {
  const d = new DOMParser().parseFromString(`<math><semantics><mrow><msup><mi>a</mi><mn>2</mn></msup></mrow><annotation encoding="application/x-tex">{${B}displaystyle a^{2}}</annotation></semantics></math>`, 'text/html');
  assert.equal(mathmlToTeX(d.querySelector('math')), 'a^{2}');
  const d2 = new DOMParser().parseFromString('<math><mfrac><mn>1</mn><msqrt><mi>x</mi></msqrt></mfrac><mo>≤</mo><msub><mi>x</mi><mn>0</mn></msub></math>', 'text/html');
  assert.equal(mathmlToTeX(d2.querySelector('math')), `${B}frac{1}{${B}sqrt{x}}${B}le {x}_{0}`);
});

test('equations pasted from Word (OMML in the clipboard HTML) become formulas; their pictures are dropped', () => {
  const eq = `<m:oMath><i><span style='font-family:"Cambria Math"'><m:r>x</m:r></span></i><m:sSup><m:sSupPr><span><m:ctrlPr></m:ctrlPr></span></m:sSupPr><m:e><m:r>y</m:r></m:e><m:sup><m:r>2</m:r></m:sup></m:sSup><m:f><m:fPr><m:type m:val=lin /></m:fPr><m:num><m:r>a</m:r></m:num><m:den><m:r>b</m:r></m:den></m:f></m:oMath>`;
  assert.equal(wordEquationToTeX(eq), 'x{y}^{2}{a}/{b}');
  const html = `<p class=MsoNormal>Word: <!--[if gte msEquation 12]>${eq}<![endif]--><![if !msEquation]><span><img src="file:///C:/x.png"></span><![endif]> vége</p>`;
  assert.equal(cleanPastedHTML(html), '<p>Word: <span data-tex="x{y}^{2}{a}/{b}" data-display="0" data-wrap="1"></span> vége</p>');
});

test('a formula copied out of the app carries its TeX as text (Word, e-mail…)', () => {
  const ed = new Editor({ element: document.getElementById('host'), extensions: [StarterKit, X.MathNode], content: '<p>a <span data-tex="x^2"></span> b</p>' });
  const html = ed.getHTML();
  assert.match(html, /<span class="math[^"]*" data-tex="x\^2"[^>]*>\$x\^2\$<\/span>/);
  ed.commands.setContent(html);                                      // and read back as the same formula
  const m = ed.getJSON().content[0].content[1];
  assert.deepEqual({ type: m.type, attrs: { ...m.attrs } }, { type: 'math', attrs: { tex: 'x^2', display: false, wrap: false } });
  ed.destroy();
});

test('numbering started again stays apart from the list before it', () => {
  const ed = new Editor({ element: document.getElementById('host'), extensions: [StarterKit.configure({ orderedList: false, listItem: false, trailingNode: false }), ListItem, X.KvOrderedList, X.ListJoin] });
  const li = t => ({ type: 'listItem', content: [{ type: 'paragraph', content: [{ type: 'text', text: t }] }] });
  ed.commands.setContent({ type: 'doc', content: [{ type: 'orderedList', content: [li('a'), li('b')] }, { type: 'paragraph' }] });
  // a list put right after it: joined (numbering goes on) – unless it was started again on purpose
  const at = ed.state.doc.firstChild.nodeSize;
  ed.view.dispatch(ed.state.tr.replaceWith(at, at + 2, ed.schema.nodes.orderedList.create({ start: 1, restart: true }, [ed.schema.nodeFromJSON(li('c'))])));
  assert.deepEqual(ed.getJSON().content.map(n => n.type), ['orderedList', 'orderedList']);
  ed.view.dispatch(ed.state.tr.setNodeMarkup(at, undefined, { ...ed.state.doc.child(1).attrs, restart: false }));
  assert.deepEqual(ed.getJSON().content.map(n => n.type), ['orderedList']);
  ed.destroy();
});

test('autoFences keeps Hungarian reversed interval unions and optional [...] TeX arguments intact', () => {
  const L = `${B}mathopen{}${B}left`, R = `${B}mathclose{}`;
  assert.equal(autoFences(`[0; ${B}frac{${B}pi}{2}[ ${B}cup ]${B}frac{3${B}pi}{2}; 2${B}pi]`),
    `[0; ${B}frac{${B}pi}{2}[ ${B}cup ]${B}frac{3${B}pi}{2}; 2${B}pi]`);
  assert.equal(autoFences(`]a; b[ ${B}cup ]c; d[`), `]a; b[ ${B}cup ]c; d[`);
  assert.equal(autoFences(`${B}{ x ${B}in ${B}mathbb{R} ${B}mid x ${B}in ]0; 1[ ${B}}`),
    `${L}${B}{ x ${B}in ${B}mathbb{R} ${B}mid x ${B}in ]0; 1[ ${B}right${B}}${R}`);
  assert.equal(autoFences(`${B}xrightarrow[x ${B}to 0]{f}`), `${B}xrightarrow[x ${B}to 0]{f}`);
  assert.equal(autoFences(`${B}begin{aligned}[t] x &= (a+b) ${B}end{aligned}`),
    `${B}begin{aligned}[t] x &= ${L}(a+b${B}right)${R} ${B}end{aligned}`);
});

test('primesTeX, boldCells, and hun handle 90^\\degree, \\\\[6pt], \\hline, and \\\\int safely', () => {
  assert.equal(primesTeX(`90^${B}degree + 45^{${B}degree}`), `90${B}degree + 45${B}degree`);
  assert.equal(boldCells(`${B}begin{aligned}[t] x &= 1 ${B}${B}[6pt] y &= 2 ${B}end{aligned}`),
    `${B}begin{aligned}[t]${B}boldsymbol{ x }&${B}boldsymbol{= 1 }${B}${B}[6pt]${B}boldsymbol{ y }&${B}boldsymbol{= 2 }${B}end{aligned}`);
  const arr = boldCells(`${B}begin{array}{c}${B}hline a ${B}${B} ${B}hline b ${B}end{array}`);
  assert.ok(!arr.includes(`${B}boldsymbol{${B}hline`), '\\hline is kept outside \\boldsymbol');
  const h = hun(`x &= 1 ${B}${B}int = 2`, false, false);
  assert.ok(!h.includes(`${B}${B}int${B}limits`), '\\\\int after row break does not receive \\limits');
});

test('formula editor Shift+Enter (nextRowTeX) ignores = inside braces and nested matrices', () => {
  const sum = `${B}sum_{i=1}^{n} a_i = 10`;
  assert.equal(topLevelEq(sum), sum.lastIndexOf('='));
  const r1 = nextRowTeX(sum);
  assert.equal(r1.tex, `${B}begin{aligned}${B}sum_{i=1}^{n} a_i &= 10${B}${B}${B}placeholder{}&=${B}placeholder{}${B}end{aligned}`);
  const r2 = nextRowTeX(`A = ${B}begin{pmatrix}1&2${B}${B}3&4${B}end{pmatrix}`);
  assert.equal(r2.wrapped, false);
  assert.ok(r2.tex.startsWith(`${B}begin{aligned}A &= ${B}begin{pmatrix}1&2${B}${B}3&4${B}end{pmatrix}${B}${B}`));
  const r3 = nextRowTeX(`${B}begin{aligned}A &= ${B}begin{pmatrix}1&2${B}${B}3&4${B}end{pmatrix}${B}end{aligned}`);
  assert.equal(r3.wrapped, true);
  assert.equal(r3.boxes, 2);
});

test('envToTeX strips starred \\tag* and pasted "$5 és $10" stays plain text', () => {
  assert.equal(X.envToTeX('equation', `x=1 ${B}tag*{(*)}`), 'x=1');
  const ed = new Editor({ element: document.getElementById('host'), extensions: [StarterKit, X.MathNode], content: '<p></p>' });
  const tr = ed.state.tr.insertText('Ár: $5 és $10 Ft', 1).setMeta('paste', true);
  ed.view.dispatch(tr);
  const nodes = ed.getJSON().content[0].content;
  assert.equal(nodes.some(n => n.type === 'math'), false, 'currency $5 és $10 must not become math');
  ed.destroy();
});

test('adjustTallSvgs compensates vertical-align for tall wrapping inline SVGs (Bug #3)', () => {
  const mk = (h, va) => {
    const box = document.createElement('mjx-container');
    const sv = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    sv.setAttribute('height', h);
    if (va != null) sv.style.verticalAlign = va;
    box.appendChild(sv);
    return { box, sv };
  };
  const a = mk('3.5ex', '-1.452ex');
  adjustTallSvgs(a.box, true, false);
  assert.equal(a.sv.getAttribute('data-tall'), '1');
  assert.match(a.sv.style.verticalAlign, /^calc\(.*- ?1\.452ex.*- ?0\.154em.*\)$|^calc\(.*- ?0\.154em.*- ?1\.452ex.*\)$/);

  const b = mk('3.1ex', '0ex');
  adjustTallSvgs(b.box, true, false);
  assert.equal(b.sv.getAttribute('data-tall'), '1');
  assert.equal(b.sv.style.verticalAlign, '-0.154em');

  const c = mk('3.5ex', '-1.452ex');
  adjustTallSvgs(c.box, false, false);
  assert.equal(c.sv.getAttribute('data-tall'), '1');
  assert.equal(c.sv.style.verticalAlign, '-1.452ex');

  const d = mk('2.1ex', '-0.5ex');
  adjustTallSvgs(d.box, true, false);
  assert.equal(d.sv.getAttribute('data-tall'), null);
  assert.equal(d.sv.style.verticalAlign, '-0.5ex');
});

test('autoFences sizes paired absolute-value and norm bars without breaking separators or array specs (Bug #5)', () => {
  const L = `${B}mathopen{}${B}left`, R = `${B}mathclose{}`;
  // tall fraction and exact Screenshot 1 equation
  assert.equal(autoFences(`|${B}frac{5}{-15}|`), `${L}|${B}frac{5}{-15}${B}right|${R}`);
  assert.equal(
    autoFences(`|1 - ${B}log_{${B}frac{1}{5}} x| + 2 = |3 - ${B}log_{${B}frac{1}{5}} x|`),
    `${L}|1 - ${B}log_{${B}frac{1}{5}} x${B}right|${R} + 2 = ${L}|3 - ${B}log_{${B}frac{1}{5}} x${B}right|${R}`
  );
  // separate pairs and products
  assert.equal(autoFences('|a| + |b|'), `${L}|a${B}right|${R} + ${L}|b${B}right|${R}`);
  assert.equal(autoFences('|a||b|'), `${L}|a${B}right|${R}${L}|b${B}right|${R}`);
  // nested absolute values
  assert.equal(autoFences('|1 - |x||'), `${L}|1 - ${L}|x${B}right|${R}${B}right|${R}`);
  assert.equal(autoFences('||x| - |y||'), `${L}|${L}|x${B}right|${R} - ${L}|y${B}right|${R}${B}right|${R}`);
  assert.equal(autoFences('| |x| - 1 |'), `${L}| ${L}|x${B}right|${R} - 1 ${B}right|${R}`);
  // norm bars and explicit \lvert/\rvert, \lVert/\rVert
  assert.equal(autoFences(`${B}|a${B}| + ${B}|b${B}|`), `${L}${B}|a${B}right${B}|${R} + ${L}${B}|b${B}right${B}|${R}`);
  assert.equal(autoFences(`${B}|${B}frac{v}{${B}|v${B}|}${B}|`), `${L}${B}|${B}frac{v}{${L}${B}|v${B}right${B}|${R}}${B}right${B}|${R}`);
  assert.equal(autoFences(`${B}lvert ${B}frac{a}{b} ${B}rvert`), `${L}${B}lvert ${B}frac{a}{b} ${B}right${B}rvert${R}`);
  assert.equal(autoFences(`${B}lVert v ${B}rVert`), `${L}${B}lVert v ${B}right${B}rVert${R}`);
  // already-sized delimiters stay untouched
  assert.equal(autoFences(`${B}left|x${B}right|`), `${B}left|x${B}right|`);
  // separators (set-builder, conditional probability, divisibility, evaluation bar) stay untouched
  assert.equal(autoFences(`${B}{x ${B}in ${B}mathbb{R} ${B}mid x > 0${B}}`), `${L}${B}{x ${B}in ${B}mathbb{R} ${B}mid x > 0${B}right${B}}${R}`);
  assert.equal(autoFences(`${B}{x | x > 0${B}}`), `${L}${B}{x | x > 0${B}right${B}}${R}`);
  assert.equal(autoFences(`${B}{x | |x| < 1${B}}`), `${L}${B}{x | ${L}|x${B}right|${R} < 1${B}right${B}}${R}`);
  assert.equal(autoFences('P(A | B)'), `P${L}(A | B${B}right)${R}`);
  assert.equal(autoFences('P(A | B) + P(C | D)'), `P${L}(A | B${B}right)${R} + P${L}(C | D${B}right)${R}`);
  assert.equal(autoFences('a | b'), 'a | b');
  assert.equal(autoFences('f(x)|_{x=0}'), `f${L}(x${B}right)${R}|_{x=0}`);
  // array column specification and postfix/text inside abs
  assert.equal(autoFences(`${B}begin{array}{|c|c|} a & b ${B}end{array}`), `${B}begin{array}{|c|c|} a & b ${B}end{array}`);
  assert.equal(autoFences(`|${B}text{foo}|`), `${L}|${B}text{foo}${B}right|${R}`);
  assert.equal(autoFences('|x|^2 + |n!|'), `${L}|x${B}right|${R}^2 + ${L}|n!${B}right|${R}`);
});

test('balanceOperatorBreaks splits leading infix operators so justified spacing stretches evenly on both sides', () => {
  const host = document.createElement('mjx-container');
  host.innerHTML =
    '<svg width="1.2ex" height="1.5ex" viewBox="0 -700 600 900"><g transform="scale(1,-1)"><g data-mml-node="mi"></g></g></svg>' +
    '<mjx-break size="3"> </mjx-break>' +
    '<svg width="3ex" height="1.5ex" viewBox="0 -700 1500 900"><g transform="scale(1,-1)"><g data-mml-node="mo" data-latex="+"></g><g data-mml-node="mi" transform="translate(1000, 0)"></g></g></svg>' +
    '<mjx-break size="4"> </mjx-break>' +
    '<svg width="3.2ex" height="1.5ex" viewBox="0 -700 1600 900"><g transform="scale(1,-1)"><g data-mml-node="mstyle"><g data-mml-node="mo" data-latex="="></g><g data-mml-node="mi" transform="translate(1056, 0)"></g></g></g></svg>' +
    '<mjx-break size="0"> </mjx-break>' +
    '<svg width="2ex" height="1.5ex" viewBox="0 -700 1000 900"><g transform="scale(1,-1)"><g data-mml-node="mo" data-latex=","></g><g data-mml-node="mi" transform="translate(500, 0)"></g></g></svg>';

  balanceOperatorBreaks(host);

  const tags = [...host.children].map(el => el.tagName.toLowerCase() + (el.getAttribute('size') != null ? ':' + el.getAttribute('size') : ''));
  assert.deepEqual(tags, [
    'svg',
    'mjx-break:3', 'svg', 'mjx-break:3', 'svg',
    'mjx-break:4', 'svg', 'mjx-break:4', 'svg',
    'mjx-break:0', 'svg'
  ], 'infix + and = get matching mjx-break on both sides; size=0 comma stays unsplit');

  // + chunk (1500 units, x1=1000, spU=222.2 -> opW=777.8, restW=500)
  assert.equal(host.children[2].getAttribute('viewBox'), '0 -700 777.8 900');
  assert.equal(host.children[4].getAttribute('viewBox'), '0 -700 500 900');
  assert.equal(host.children[4].querySelector('[data-mml-node="mi"]').getAttribute('transform'), 'translate(0, 0)');

  // = chunk inside bold mstyle wrapper (1600 units, x1=1056, spU=277.8 -> opW=778.2, restW=544)
  assert.equal(host.children[6].getAttribute('viewBox'), '0 -700 778.2 900');
  assert.equal(host.children[8].getAttribute('viewBox'), '0 -700 544 900');
  assert.equal(host.children[8].querySelector('[data-mml-node="mi"]').getAttribute('transform'), 'translate(0, 0)');
  // size="0" break space is frozen to non-justifiable ZWSP so justified text never stretches a 0-width break
  assert.equal(host.children[9].textContent, '\u200B');
  assert.equal(host.children[9].getAttribute('style'), 'letter-spacing:0;');

  // freezeBreakSpaces replaces justifiable ASCII spaces with non-justifiable ZWSP + fixed padding
  const host2 = document.createElement('mjx-container');
  host2.innerHTML = '<svg></svg><mjx-break size="3"> </mjx-break><svg></svg><mjx-break newline="true"> </mjx-break><svg></svg>';
  freezeBreakSpaces(host2);
  const brks = host2.querySelectorAll('mjx-break');
  assert.equal(brks[0].textContent, '\u200B');
  assert.ok((brks[0].getAttribute('style') || '').includes('padding-left:0.2222em'));
  assert.equal(brks[1].textContent, ' ', 'forced newline break is untouched');
});

test('balanceOperatorBreaks does not split or clip unary -, (, | after , or ; (Item #9)', () => {
  // (1; -2): ";" ends previous SVG, followed by mjx-break size="1" or "2" and unary "-" with no rspace
  const host = document.createElement('mjx-container');
  host.innerHTML =
    '<svg width="2ex" height="1.5ex" viewBox="0 -700 1000 900"><g transform="scale(1,-1)"><g data-mml-node="mn"></g><g data-mml-node="mo" data-latex=";"></g></g></svg>' +
    '<mjx-break size="2"> </mjx-break>' +
    '<svg width="2.6ex" height="1.5ex" viewBox="0 -700 1278 900"><g transform="scale(1,-1)"><g data-mml-node="mo" data-latex="-"><path d="M50 250L720 250L720 300L50 300Z"></path></g><g data-mml-node="mn" transform="translate(778, 0)"></g></g></svg>' +
    '<mjx-break size="2"> </mjx-break>' +
    '<svg width="2.4ex" height="1.5ex" viewBox="0 -700 1200 900"><g transform="scale(1,-1)"><g data-mml-node="mo" data-latex="("></g><g data-mml-node="mn" transform="translate(389, 0)"></g></g></svg>' +
    '<mjx-break size="1"> </mjx-break>' +
    '<svg width="2.4ex" height="1.5ex" viewBox="0 -700 1200 900"><g transform="scale(1,-1)"><g data-mml-node="mo" data-latex="|"></g><g data-mml-node="mi" transform="translate(278, 0)"></g></g></svg>';

  balanceOperatorBreaks(host);

  assert.equal(host.querySelectorAll('svg').length, 4, 'unary -, (, | after punctuation must remain unsplit');
  assert.equal(host.querySelectorAll('mjx-break').length, 3, 'no extra mjx-break injected after unary -/(/|');
  assert.equal(host.querySelectorAll('svg')[1].getAttribute('viewBox'), '0 -700 1278 900', 'unary - viewBox is not clipped');

  // Explicit form="prefix" or path extending into opW must also never split even with size="3"
  const host2 = document.createElement('mjx-container');
  host2.innerHTML =
    '<svg width="1ex" height="1.5ex" viewBox="0 -700 500 900"><g transform="scale(1,-1)"><g data-mml-node="mi"></g></g></svg>' +
    '<mjx-break size="3"> </mjx-break>' +
    '<svg width="2.6ex" height="1.5ex" viewBox="0 -700 1278 900"><g transform="scale(1,-1)"><g data-mml-node="mo" form="prefix" data-latex="-"></g><g data-mml-node="mn" transform="translate(778, 0)"></g></g></svg>' +
    '<mjx-break size="3"> </mjx-break>' +
    '<svg width="2.6ex" height="1.5ex" viewBox="0 -700 1278 900"><g transform="scale(1,-1)"><g data-mml-node="mo" data-latex="-"><path d="M50 250L700 250Z"></path></g><g data-mml-node="mn" transform="translate(778, 0)"></g></g></svg>';
  balanceOperatorBreaks(host2);
  assert.equal(host2.querySelectorAll('svg').length, 3, 'prefix mo and unspaced glyph path are not clipped/split');
});

test('autoFences handles P(X \\in ]0; 1]), interval products/powers, and divisibility bars across text/logic (Item #10)', () => {
  const L = `${B}mathopen{}${B}left`, R = `${B}mathclose{}`;
  assert.equal(autoFences(`P(X ${B}in ]0; 1])`), `P${L}(X ${B}in ]0; 1]${B}right)${R}`);
  assert.equal(autoFences(`P(X ${B}in ]0; 1[)`), `P${L}(X ${B}in ]0; 1[${B}right)${R}`);
  assert.equal(autoFences(`P(X ${B}in ]0; 1] ${B}cup ]2; 3])`), `P${L}(X ${B}in ]0; 1] ${B}cup ]2; 3]${B}right)${R}`);
  assert.equal(autoFences(`]0; 1[ ${B}times ]0; 1[`), `]0; 1[ ${B}times ]0; 1[`);
  assert.equal(autoFences(`]0; 1[ ${B}cdot 2`), `]0; 1[ ${B}cdot 2`);
  assert.equal(autoFences(`]0; 1[^2`), `]0; 1[^2`);
  assert.equal(autoFences(`]0; 1['`), `]0; 1['`);
  assert.equal(autoFences(`a | b ${B}text{ és } b | c`), `a | b ${B}text{ és } b | c`);
  assert.equal(autoFences(`a | b ${B}implies b | c`), `a | b ${B}implies b | c`);
  assert.equal(autoFences(`a | b ${B}land b | c`), `a | b ${B}land b | c`);
  assert.equal(autoFences('a | b; c | d'), 'a | b; c | d');
  assert.equal(autoFences(`${B}{ x | x > 0 ${B}land |x| < 1 ${B}}`), `${L}${B}{ x | x > 0 ${B}land ${L}|x${B}right|${R} < 1 ${B}right${B}}${R}`);
  assert.equal(autoFences('|(1; 2)|'), `${L}|${L}(1; 2${B}right)${R}${B}right|${R}`);
});

test('boldCells bolds braced first cells in pmatrix/aligned/cases while keeping mandatory args of array/tabular/alignat (Item #11)', () => {
  assert.equal(
    boldCells(`${B}begin{pmatrix}{x+1} & 2 ${B}${B} 3 & 4${B}end{pmatrix}`),
    `${B}begin{pmatrix}${B}boldsymbol{{x+1} }&${B}boldsymbol{ 2 }${B}${B}${B}boldsymbol{ 3 }&${B}boldsymbol{ 4}${B}end{pmatrix}`
  );
  assert.equal(
    boldCells(`${B}begin{aligned}{a+b} &= c${B}end{aligned}`),
    `${B}begin{aligned}${B}boldsymbol{{a+b} }&${B}boldsymbol{= c}${B}end{aligned}`
  );
  assert.equal(
    boldCells(`${B}begin{cases}{x+1} & x>0 ${B}${B} 0 & x${B}le 0${B}end{cases}`),
    `${B}begin{cases}${B}boldsymbol{{x+1} }&${B}boldsymbol{ x>0 }${B}${B}${B}boldsymbol{ 0 }&${B}boldsymbol{ x${B}le 0}${B}end{cases}`
  );
  assert.equal(
    boldCells(`${B}begin{array}{@{}c|c@{}} a & b ${B}end{array}`),
    `${B}begin{array}{@{}c|c@{}}${B}boldsymbol{ a }&${B}boldsymbol{ b }${B}end{array}`
  );
  assert.equal(
    boldCells(`${B}begin{alignat*}{2} a &= b ${B}end{alignat*}`),
    `${B}begin{alignat*}{2}${B}boldsymbol{ a }&${B}boldsymbol{= b }${B}end{alignat*}`
  );
  assert.equal(
    boldCells(`${B}begin{alignedat}{2} a &= b ${B}end{alignedat}`),
    `${B}begin{alignedat}{2}${B}boldsymbol{ a }&${B}boldsymbol{= b }${B}end{alignedat}`
  );
});

test('tabs.js trimTrailingSpace preserves formulas and images preceded by text + space (Item #15)', () => {
  const p = document.createElement('p');
  p.innerHTML = 'Bal<span class="tab"></span>Jobb <span class="math"><mjx-container><svg></svg></mjx-container></span>';
  const tab = p.querySelector('span.tab');
  const math = p.querySelector('span.math');
  const r = document.createRange();
  r.setStartAfter(tab);
  r.setEnd(p, p.childNodes.length);
  trimTrailingSpace(p, r, null);
  assert.equal(r.intersectsNode(math), true, 'trailing .math after text+space stays inside measured range');

  const pImg = document.createElement('p');
  pImg.innerHTML = 'Bal<span class="tab"></span>Kép <img src="x.png">';
  const tabImg = pImg.querySelector('span.tab');
  const img = pImg.querySelector('img');
  const rImg = document.createRange();
  rImg.setStartAfter(tabImg);
  rImg.setEnd(pImg, pImg.childNodes.length);
  trimTrailingSpace(pImg, rImg, null);
  assert.equal(rImg.intersectsNode(img), true, 'trailing img after text+space stays inside measured range');

  const pText = document.createElement('p');
  pText.innerHTML = 'Bal<span class="tab"></span>Jobb   ';
  const tabText = pText.querySelector('span.tab');
  const rText = document.createRange();
  rText.setStartAfter(tabText);
  rText.setEnd(pText, pText.childNodes.length);
  trimTrailingSpace(pText, rText, null);
  assert.equal(rText.toString(), 'Jobb', 'plain trailing spaces without following formula are still trimmed');

  const pBoth = document.createElement('p');
  pBoth.innerHTML = 'Bal<span class="tab"></span>Jobb <span class="math"></span> pont   ';
  const tabBoth = pBoth.querySelector('span.tab');
  const mathBoth = pBoth.querySelector('span.math');
  const rBoth = document.createRange();
  rBoth.setStartAfter(tabBoth);
  rBoth.setEnd(pBoth, pBoth.childNodes.length);
  trimTrailingSpace(pBoth, rBoth, null);
  assert.equal(rBoth.intersectsNode(mathBoth), true, 'formula before trailing text stays inside range');
  assert.equal(rBoth.toString(), 'Jobb  pont', 'trailing spaces after text following formula are trimmed');
});

test('MathNode keeps inline rendering for display math, respects wrap=false independently, runs envToTeX inside $$/\\[, and merges paste marks (Item #7)', () => {
  const ed = new Editor({
    element: document.getElementById('host'),
    extensions: [StarterKit, X.MathNode],
    content: '<p><span data-tex="x^2" data-display="1" data-wrap="0"></span></p>'
  });
  const domSpan = ed.view.dom.querySelector('span.math');
  assert.ok(domSpan, 'math node rendered');
  assert.equal(domSpan.classList.contains('disp'), false, 'display=true renders inline without .disp centered block class');
  assert.equal(domSpan.classList.contains('wrap'), false, 'wrap=false is respected even when display=true');

  // Toggle wrap to true -> adds .wrap, still no .disp
  ed.view.dispatch(ed.state.tr.setNodeMarkup(1, undefined, { tex: 'x^2', display: true, wrap: true }));
  assert.equal(domSpan.classList.contains('wrap'), true);
  assert.equal(domSpan.classList.contains('disp'), false);

  // Paste $$\begin{align}...\end{align}$$ and \[\begin{equation}...\end{equation}\]
  ed.commands.setContent('<p></p>');
  const paste1 = ed.state.tr.insertText(`$$${B}begin{align} x &= 1 ${B}label{e1} ${B}${B} y &= 2 ${B}end{align}$$ és ${B}[${B}begin{equation} E=mc^2 ${B}tag{1} ${B}end{equation}${B}]`, 1).setMeta('paste', true);
  ed.view.dispatch(paste1);
  const mathNodes = ed.getJSON().content[0].content.filter(n => n.type === 'math');
  assert.equal(mathNodes.length, 2);
  assert.equal(mathNodes[0].attrs.tex, `${B}begin{aligned}x &= 1  ${B}${B} y &= 2${B}end{aligned}`);
  assert.equal(mathNodes[1].attrs.tex, 'E=mc^2');

  // Paste italic $a+b$ into bold cursor position -> merges both bold and italic marks
  ed.commands.setContent('<p><strong>ab</strong></p>');
  ed.commands.setTextSelection(2);
  const italicMark = ed.schema.marks.italic.create();
  const paste2 = ed.state.tr.insert(2, ed.schema.text('$a+b$', [italicMark])).setMeta('paste', true);
  ed.view.dispatch(paste2);
  const pastedMath = ed.getJSON().content[0].content.find(n => n.type === 'math');
  assert.ok(pastedMath, 'pasted formula created');
  const markNames = (pastedMath.marks || []).map(m => m.type).sort();
  assert.deepEqual(markNames, ['bold', 'italic'], 'paste merges cursor marks with pasted text marks');
  ed.destroy();
});

test('mathEditor tracks TeX edit source verbatim, resolves Windows font glob, and guards against broken TeX (Items #8 & #24)', async () => {
  // Verify Vite dev-server browser transform resolves relative ../node_modules/mathlive/fonts/*.woff2 on Windows
  const transformed = await server.transformRequest('/src/mathEditor.js');
  assert.ok(transformed && transformed.code, 'Vite transforms src/mathEditor.js without path resolution errors');
  assert.match(transformed.code, /KaTeX_Main-Regular\.woff2/, 'mathlive font glob matched KaTeX woff2 fonts');

  // Structural TeX syntax checks
  assert.equal(texSyntaxError(`${B}frac{1}{2} + ${B}left(x${B}right)`), null);
  assert.equal(texSyntaxError(']0; 1[ + a'), null);
  assert.match(texSyntaxError(`${B}frac{1}{2 + x`) || '', /hiányzik egy záró kapcsos zárójel/);
  assert.match(texSyntaxError(`${B}frac{1}{2}}`) || '', /fölösleges záró \}/);
  assert.match(texSyntaxError(`${B}begin{cases} a ${B}${B} b`) || '', /hiányzik a lezárás: \\end\{cases\}/);
  assert.match(texSyntaxError(`${B}left( x + 1`) || '', /van \\left, de hiányzik a párja/);

  // Interactive TeX-mode dialog behavior
  let applied = null;
  openMathEditor({ tex: `${B}frac{1}{2}`, editing: true, wrap: false, onApply: (t, w) => { applied = { t, w }; } });
  assert.equal(isMathEditorOpen(), true);
  const dlg = document.getElementById('mathDlg');
  assert.equal(dlg.querySelector('#mdFwrap').style.height, '', 'no inline height lock on #mdFwrap without saved custom height');
  const texBox = dlg.querySelector('#mdTex');
  const mf = dlg.querySelector('#mdField');
  const okBtn = dlg.querySelector('#mdOk');

  // Simulate editing raw broken TeX in #mdTex (even if mf holds something else)
  mf.value = `${B}frac{1}{2}`;
  texBox.value = `${B}frac{1}{2 + x`;
  texBox.dispatchEvent(new Event('input'));
  assert.equal(okBtn.disabled, true, 'broken TeX disables #mdOk');
  assert.ok(dlg.querySelector('#mdPrev .merr'), 'preview displays .merr for broken TeX');
  applyMathEditor();
  assert.equal(applied, null, 'apply blocks inserting broken TeX');
  assert.equal(isMathEditorOpen(), true, 'dialog remains open on TeX error');

  // Fix TeX in #mdTex -> apply submits texBox.value verbatim (not mf.value)
  texBox.value = `${B}frac{1}{2 + y}`;
  texBox.dispatchEvent(new Event('input'));
  assert.equal(okBtn.disabled, false, 'valid TeX re-enables #mdOk');
  assert.equal(mf.value, `${B}frac{1}{2}`, 'editing #mdTex does not synchronously bounce through mf.value on keystroke');
  applyMathEditor();
  assert.deepEqual(applied, { t: `${B}frac{1}{2 + y}`, w: false }, 'apply submits raw #mdTex verbatim in TeX mode');
  assert.equal(isMathEditorOpen(), false);
});

test('MathJax 4 \\degree macro prevents spurious <mjx-break> before ° and balances justified spacing', async () => {
  const { createRequire } = await import('node:module');
  const req = createRequire(import.meta.url);
  const cfg = mjConfig('bonum', '', () => {});
  const savedWin = globalThis.window;
  delete globalThis.window;
  try {
    const MathJax = req('mathjax');
    await MathJax.init({
      loader: { load: ['input/tex', 'output/svg'], require: file => req(req.resolve(file, { paths: [process.cwd()] })) },
      output: { font: 'mathjax-bonum', linebreaks: { inline: true } },
      svg: { fontCache: 'none' },
      tex: cfg.tex
    });
    fixFontGlyphs(MathJax.startup.output.font);
    const render = async tex => {
      const node = await MathJax.tex2svgPromise(hun(primesTeX(tex), false, false), { display: false });
      const html = MathJax.startup.adaptor.outerHTML(node);
      assert.equal(/merror|mjx-error/.test(html), false, `${tex} renders without TeX error`);
      const host = document.createElement('div');
      host.innerHTML = html;
      const mjx = host.firstElementChild;
      balanceOperatorBreaks(mjx);
      return mjx;
    };
    // Single-term degree expressions must remain a single tight SVG with zero <mjx-break>
    for (const tex of ['30^\\circ', '30\\degree', '\\sin 30^\\circ', '30\\degree\\text{-os}', '(30^\\circ)', '20°C']) {
      const mjx = await render(tex);
      assert.equal(mjx.querySelectorAll('svg').length, 1, `${tex} stays a single SVG`);
      assert.equal(mjx.querySelectorAll('mjx-break').length, 0, `${tex} has no <mjx-break> before degree`);
    }
    // Bold \degree keeps thickened bold 0xB0 glyph without injecting <mjx-break>
    const boldNode = await MathJax.tex2svgPromise(hun(primesTeX('30^\\circ'), false, true), { display: false });
    const boldHtml = MathJax.startup.adaptor.outerHTML(boldNode);
    assert.equal(/merror|mjx-error/.test(boldHtml), false, 'bold 30^\\circ renders without TeX error');
    assert.equal((boldHtml.match(/<mjx-break/g) || []).length, 0, 'bold 30^\\circ has no <mjx-break>');
    assert.ok(boldHtml.includes(MathJax.startup.output.font.variant.bold.chars[0xB0][3].p), 'bold 30^\\circ uses thickened bold 0xB0 glyph');

    // Compound equation: balanced breaks on BOTH sides of + and =, zero breaks before °
    const sum = await render('30^\\circ + 60^\\circ = 90^\\circ');
    const seq = [...sum.children].map(el => el.tagName.toLowerCase() + (el.getAttribute('size') != null ? ':' + el.getAttribute('size') : ''));
    assert.deepEqual(seq, [
      'svg', 'mjx-break:3', 'svg', 'mjx-break:3',
      'svg', 'mjx-break:4', 'svg', 'mjx-break:4', 'svg'
    ], '30° + 60° = 90° has symmetric breaks around + and = and none before °');

    // 20\,\degree\text{C}: zero-width break before \, is frozen to non-justifiable ZWSP
    const degC = await render('20\\,\\degree\\text{C}');
    const zeroBrks = [...degC.querySelectorAll('mjx-break[size="0"]')];
    assert.ok(zeroBrks.every(b => b.textContent === '\u200B'), 'size="0" breaks before \\, are frozen to ZWSP');
  } finally {
    globalThis.window = savedWin;
  }
});
