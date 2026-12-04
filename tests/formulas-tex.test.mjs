// The TeX clean-up shared with Matekos Doksi (src/texfix.js, used by src/math.js): primes and degrees from the formula
// editor (MathLive) become what TeX writes, typed brackets grow, Greek letters are upright.
import test from 'node:test';
import assert from 'node:assert/strict';
const { primesTeX } = await import('../src/math.js');

test('\\degree, \\doubleprime, \\prime on the line and x^{\\prime}^{\\prime} become TeX primes and degrees', () => {
  assert.equal(primesTeX(String.raw`1\degree2\prime3\doubleprime`), String.raw`1{}^{\circ}2'3''`);
  assert.equal(primesTeX(String.raw`f^{\prime}^{\prime}(x)`), "f''(x)");
  assert.equal(primesTeX(String.raw`f^{\prime}(x)+g^\prime`), "f'(x)+g'");
  assert.equal(primesTeX(String.raw`a\tripleprime`), "a'''");
  assert.equal(primesTeX(String.raw`x^2\degree`), String.raw`x^2{}^{\circ}`);
});
test('primes in a superscript and prime characters become plain TeX primes', () => {
  assert.equal(primesTeX(String.raw`1^{\circ}2'3^{''}`), String.raw`1^{\circ}2'3''`);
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
  for (const t of ["f'(x)", String.raw`x^{\prime 2}`, String.raw`\primes`, String.raw`60^\circ`, String.raw`\degrees`]) assert.equal(primesTeX(t), t);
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

const { hunTexError } = await import('../src/math.js');
test('TeX errors are explained in Hungarian (and an unknown one keeps its own words)', () => {
  const B = String.fromCharCode(92);
  assert.equal(hunTexError('Missing close brace'), 'Hibás képlet: hiányzik egy záró kapcsos zárójel: }');
  assert.equal(hunTexError(`Undefined control sequence ${B}frak`), `Hibás képlet: ismeretlen parancs: ${B}frak`);
  assert.equal(hunTexError(`Missing ${B}end{cases}`), `Hibás képlet: hiányzik a lezárás: ${B}end{cases}`);
  assert.equal(hunTexError('Something new'), 'Hibás képlet: Something new');
  assert.equal(hunTexError(''), 'Hibás képlet');
});
