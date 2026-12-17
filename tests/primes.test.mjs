// Primes and degrees from the formula editor (MathLive) become what TeX writes (src/math.js primesTeX).
import test from 'node:test';
import assert from 'node:assert/strict';
const { primesTeX } = await import('../src/math.js');

test('\\degree, upper-index \\circ, degree glyphs, and primes normalize cleanly', () => {
  assert.equal(primesTeX(String.raw`1\degree2\prime3\doubleprime`), String.raw`1\degree2'3''`);
  assert.equal(primesTeX(String.raw`f^{\prime}^{\prime}(x)`), "f''(x)");
  assert.equal(primesTeX(String.raw`f^{\prime}(x)+g^\prime`), "f'(x)+g'");
  assert.equal(primesTeX(String.raw`a\tripleprime`), "a'''");
  assert.equal(primesTeX(String.raw`x^2\degree`), String.raw`x^2\degree`);
  assert.equal(primesTeX(String.raw`90^{\circ} + 45^\circ + 30{}^{\circ}`), String.raw`90\degree + 45\degree + 30\degree`);
  assert.equal(primesTeX('90° + 45˚ + 30º'), String.raw`90\degree + 45\degree + 30\degree`);
  assert.equal(primesTeX('20°C + 20 °C'), String.raw`20\degree C + 20 \degree C`);
  assert.equal(primesTeX(String.raw`20^{\circ}C`), String.raw`20\degree C`);
  assert.equal(primesTeX(String.raw`\text{90° és 45˚}`), String.raw`\text{90° és 45°}`);
  assert.equal(primesTeX(String.raw`f \circ g`), String.raw`f \circ g`);
});
test('primes in a superscript and prime characters become plain TeX primes', () => {
  assert.equal(primesTeX(String.raw`1^{\circ}2'3^{''}`), String.raw`1\degree2'3''`);
  assert.equal(primesTeX(String.raw`f^{\doubleprime}`), "f''");
  assert.equal(primesTeX('2′3″'), "2'3''");
});
const { autoFences } = await import('../src/math.js');
const L = String.raw`\mathopen{}\left`, R = String.raw`\mathclose{}`;
test('typed brackets grow with their content (\\left … \\right), unpaired ones stay', () => {
  assert.equal(autoFences('f(x)=(a+b)'), `f${L}(x\\right)${R}=${L}(a+b\\right)${R}`);
  assert.equal(autoFences(String.raw`\{x\}`), `${L}\\{x\\right\\}${R}`);
  assert.equal(autoFences('[0;1)'), `${L}[0;1\\right)${R}`);                           // half-open interval
  for (const t of [']a;b[', String.raw`\left[\frac15;\infty\right[`, String.raw`\sqrt[3]{x}`, String.raw`\text{(azaz x)}`, String.raw`\big(x\big)`, '{(a}b)'])
    assert.equal(autoFences(t), t);                                                    // unpaired, sized, arguments, text, across groups
  assert.equal(autoFences(String.raw`\begin{cases}(a & b)\\ c\end{cases}`), String.raw`\begin{cases}(a & b)\\ c\end{cases}`);   // across cells
  assert.equal(autoFences(String.raw`\sqrt[3]{(x)}`), String.raw`\sqrt[3]{${L}(x\right)${R}}`);
});

test('primes that are already right, other commands and primes inside a superscript stay', () => {
  for (const t of ["f'(x)", String.raw`x^{\prime 2}`, String.raw`\primes`, String.raw`60\degree`, String.raw`\degrees`]) assert.equal(primesTeX(t), t);
});

const { boldText, hun, fixFontGlyphs, shiftGlyphY, thickenRingGlyph, balanceGlyphSidebearings } = await import('../src/math.js');
test('boldText and hun make \\text bold inside bold formulas', () => {
  assert.equal(boldText(String.raw`x = 1 \text{ ha } y > 0`), String.raw`x = 1 \textbf{ ha } y > 0`);
  assert.equal(boldText(String.raw`a \\text{kept}`), String.raw`a \\text{kept}`);
  const b = hun(String.raw`x + \text{és } 90\degree`, false, true);
  assert.ok(b.includes(String.raw`\textbf{és }`), 'bold formula converts \\text to \\textbf');
  const n = hun(String.raw`x + \text{és } 90\degree`, false, false);
  assert.ok(n.includes(String.raw`\text{és }`) && !n.includes(String.raw`\textbf{`), 'normal formula keeps \\text');
});

test('fixFontGlyphs synthesizes bold degree ring and vertically aligns brackets to text line', () => {
  const degPath = '350 533C350 619 286 686 203 686C118 686 50 619 50 534C50 448 116 380 200 380C284 380 350 447 350 533M293 533C293 479 252 437 200 437C149 437 106 480 106 533C106 586 148 629 202 629C252 629 293 586 293 533';
  const paren = [0.694, 0.174, 0.459, { p: '379-146L215 225' }];
  const fakeFont = {
    variant: {
      normal: { chars: { 0x48: [0.681, 0, 0.8, { p: '0 0L0 681' }], 0xB0: [0.686, -0.38, 0.4, { p: degPath }], 0x28: paren } },
      bold: { chars: { 0xB0: [0.686, -0.38, 0.4, { p: degPath }], 0x28: [0.737, 0.155, 0.32, { p: '289-155L186 187' }] } }
    }
  };
  fixFontGlyphs(fakeFont);
  assert.notEqual(fakeFont.variant.bold.chars[0xB0][3].p, degPath, 'bold 0xB0 gets thickened path');
  const normMid = (fakeFont.variant.normal.chars[0x28][0] - fakeFont.variant.normal.chars[0x28][1]) / 2;
  const boldMid = (fakeFont.variant.bold.chars[0x28][0] - fakeFont.variant.bold.chars[0x28][1]) / 2;
  const target = 0.681 * 0.48;
  assert.ok(Math.abs(normMid - target) < 0.005, 'normal ( aligned to text line');
  assert.ok(Math.abs(boldMid - target) < 0.005, 'bold ( aligned to text line');
  const shifted = shiftGlyphY([0.694, 0.174, 0.459, { p: '379-146L215 225' }], 0.05);
  assert.equal(shifted[3].p, '379-96L215 275');
  const crossZero = shiftGlyphY([0.694, 0.02, 0.459, { p: '379-20L215 225' }], 0.05);
  assert.equal(crossZero[3].p, '379 30L215 275', 'negative Y crossing zero inserts space separator');
  assert.ok(thickenRingGlyph([0.686, -0.38, 0.4, { p: degPath }])[2] > 0.4);
});

test('balanceGlyphSidebearings and fixFontGlyphs equalize asymmetric degree sidebearings (e.g. Fira 0xB0)', () => {
  const bboxX = p => {
    const nums = (p.match(/-?\d*\.?\d+/g) || []).map(Number);
    let minX = Infinity, maxX = -Infinity;
    for (let i = 0; i + 1 < nums.length; i += 2) { if (nums[i] < minX) minX = nums[i]; if (nums[i] > maxX) maxX = nums[i]; }
    return [minX, maxX];
  };
  // Already-symmetric glyph (Bonum: LSB=50, RSB=50) stays untouched
  const sym = [0.686, -0.38, 0.4, { p: '50 533L350 533L200 686' }];
  assert.equal(balanceGlyphSidebearings(sym), sym);

  // Right-heavy asymmetric glyph (Fira normal: adv=523, x=[55..383], LSB=55, RSB=140)
  const firaNorm = [0.701, -0.381, 0.523, { p: '55 541L383 541L219 701M105 541L333 541' }];
  const firaBold = [0.71, -0.369, 0.521, { p: '39 540L396 540L218 710M100 540L335 540' }];
  const fakeFira = {
    variant: {
      normal: { chars: { 0x48: [0.68, 0, 0.7, { p: '0 0L0 680' }], 0xB0: firaNorm } },
      bold: { chars: { 0xB0: firaBold } }
    }
  };
  fixFontGlyphs(fakeFira);
  const nOut = fakeFira.variant.normal.chars[0xB0];
  const [nMin, nMax] = bboxX(nOut[3].p);
  assert.equal(nMin, Math.round(nOut[2] * 1000) - nMax, 'normal Fira 0xB0 has equal left and right sidebearings');
  assert.equal(nOut[2], 0.438, 'normal Fira 0xB0 trims excess right sidebearing');

  const bOut = fakeFira.variant.bold.chars[0xB0];
  const [bMin, bMax] = bboxX(bOut[3].p);
  assert.equal(bMin, Math.round(bOut[2] * 1000) - bMax, 'bold Fira 0xB0 has equal left and right sidebearings');
  assert.equal(bOut[2], 0.437, 'bold Fira 0xB0 trims excess right sidebearing');

  // Left-heavy asymmetric glyph (LSB=150, RSB=50) shifts left to LSB=50, RSB=50
  const leftHeavy = balanceGlyphSidebearings([0.686, -0.38, 0.5, { p: '150 533L450 533L300 686' }]);
  const [lMin, lMax] = bboxX(leftHeavy[3].p);
  assert.equal(lMin, 50);
  assert.equal(Math.round(leftHeavy[2] * 1000) - lMax, 50);
});

const { uprightGreek } = await import('../src/math.js');
test('math italic Greek letters are drawn with the upright ones', () => {
  const cp = c => c.codePointAt(0);
  assert.equal(uprightGreek(cp('𝛼')), cp('α'));
  assert.equal(uprightGreek(cp('𝜔')), cp('ω'));
  assert.equal(uprightGreek(cp('𝛤')), cp('Γ'));
  assert.equal(uprightGreek(cp('𝛴')), cp('Σ'));
  assert.equal(uprightGreek(cp('𝜑')), cp('φ'));
  assert.equal(uprightGreek(cp('𝜙')), cp('ϕ'));
  assert.equal(uprightGreek(cp('𝜺')), cp('𝛆'));                     // bold italic -> bold upright
  assert.equal(uprightGreek(cp('𝜕')), null);                         // ∂ stays
  assert.equal(uprightGreek(cp('x')), null);
});

test("MathLive's \\imaginaryI, \\exponentialE, \\differentialD, \\differencedelta become plain TeX (MathJax drew them red)", () => {
  assert.equal(primesTeX(String.raw`\imaginaryI^2=-1`), String.raw`i^2=-1`);
  assert.equal(primesTeX(String.raw`\exponentialE^x+\imaginaryJ`), String.raw`e^x+j`);
  assert.equal(primesTeX(String.raw`\int x\,\differentialD x`), String.raw`\int x\,\mathrm{d} x`);
  assert.equal(primesTeX(String.raw`\differencedelta y`), String.raw`\Delta y`);
  assert.equal(primesTeX(String.raw`\imaginaryIx`), String.raw`\imaginaryIx`, 'only the whole command');
  assert.equal(primesTeX(String.raw`\operatorname{\mathrm{lnko}}(a;b)+\operatorname*{\mathrm{arg\,max}}`), String.raw`\operatorname{lnko}(a;b)+\operatorname*{arg\,max}`);
});

test('e and i are always italic letters: \\mathrm{e}, \\mathrm i (also pasted) become e, i – \\mathrm{d} stays upright', () => {
  assert.equal(primesTeX(String.raw`\mathrm{e}^{\mathrm{i}\pi}+1=0`), String.raw`e^{i\pi}+1=0`);
  assert.equal(primesTeX(String.raw`2\cdot\mathrm{e}+\mathrm i`), String.raw`2\cdot e+i`, 'no \\cdote');
  assert.equal(primesTeX(String.raw`\mathrm{ e }^x\,\mathrm{d}x`), String.raw`e^x\,\mathrm{d}x`);
  assert.equal(primesTeX(String.raw`\mathrm{ex}+\mathrm{id}+\mathrm{exp}`), String.raw`\mathrm{ex}+\mathrm{id}+\mathrm{exp}`, 'only the single letters');
  assert.equal(primesTeX(String.raw`\cdot\exponentialE`), String.raw`\cdot e`);
});

test('°C: \\degree inside \\text (as MathLive writes it) becomes the ° sign; the °C button\'s \\degree\\text{C} stays', () => {
  assert.equal(primesTeX(String.raw`2\text{ \degree C}`), String.raw`2\text{ °C}`);
  assert.equal(primesTeX(String.raw`20\degree\text{C}`), String.raw`20\degree\text{C}`);
  assert.equal(primesTeX(String.raw`\text{\degree}+30\degree`), String.raw`\text{°}+30\degree`);
});
