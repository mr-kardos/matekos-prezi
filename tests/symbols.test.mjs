// Mathematical signs in the text: which spaces get the width TeX gives them in a formula (src/editor/symbolSpacing.js).
import test from 'node:test';
import assert from 'node:assert/strict';
const { mathSpaces, mathOpMargins, punctGlueOffsets } = await import('../src/editor/symbolSpacing.js');
const kinds = t => mathSpaces(t).map(s => t.slice(0, s.at).replace(/\s/g, '_') + ':' + s.kind);
const margins = t => mathOpMargins(t).map(m => `${t[m.at]}@${m.at}:${m.kind}:${m.left ? 'L' : ''}${m.right ? 'R' : ''}`);

test('spaces beside relations, operations and after function names get TeX widths', () => {
  assert.deepEqual(kinds('x = 2'), ['x:rel', 'x_=:rel']);
  assert.deepEqual(kinds('a + b'), ['a:bin', 'a_+:bin']);
  assert.deepEqual(kinds('a - b'), ['a:bin', 'a_-:bin']);
  assert.deepEqual(kinds('a < b + c'), ['a:rel', 'a_<:rel', 'a_<_b:bin', 'a_<_b_+:bin']);
  assert.deepEqual(kinds('log x'), ['log:op']);
  assert.deepEqual(kinds('y = −3'), ['y:rel', 'y_=:rel']);     // a relation wins over the minus sign after it
  assert.deepEqual(kinds('y = -3'), ['y:rel', 'y_=:rel']);
});
test('ordinary prose keeps its spaces', () => {
  assert.deepEqual(kinds('Ez egy mondat – gondolatjellel, x-szel.'), []);
  assert.deepEqual(kinds('a katalógus x'), []);                   // "log" inside a word is not a function name
  assert.deepEqual(kinds(' '), []);                              // single space must not match REL.includes('')
  assert.deepEqual(kinds('aa a   '), []);                        // trailing spaces must never get .msp-rel
  assert.deepEqual(kinds('  hello  '), []);                      // leading and trailing spaces stay normal
});
test('unspaced math operators in normal text get TeX margins without doubling spaces or affecting unary signs', () => {
  // unspaced relations and binary operators
  assert.deepEqual(margins('x=2'), ['=@1:rel:LR']);
  assert.deepEqual(margins('a+b'), ['+@1:bin:LR']);
  assert.deepEqual(margins('a−b'), ['−@1:bin:LR']);
  assert.deepEqual(margins('a·b≠0'), ['·@1:bin:LR', '≠@3:rel:LR']);
  assert.deepEqual(margins('\ufffc+2=\ufffc'), ['+@1:bin:LR', '=@3:rel:LR']);
  // already-spaced operators do not double up
  assert.deepEqual(margins('x = 2'), []);
  assert.deepEqual(margins('a + b'), []);
  assert.deepEqual(margins('a - b'), []);
  // one-sided spacing only adds margin on the unspaced side
  assert.deepEqual(margins('x =2'), ['=@2:rel:R']);
  assert.deepEqual(margins('x= 2'), ['=@1:rel:L']);
  assert.deepEqual(margins('a +b'), ['+@2:bin:R']);
  assert.deepEqual(margins('a+ b'), ['+@1:bin:L']);
  // unary signs stay tight, relations next to unary signs still space properly
  assert.deepEqual(margins('y = −3'), []);
  assert.deepEqual(margins('y=−3'), ['=@1:rel:LR']);
  assert.deepEqual(margins('(−3)'), []);
  assert.deepEqual(margins('+5'), []);
  // compound ASCII relations & prose stay intact
  assert.deepEqual(margins('x<=2'), ['<@1:rel:L', '=@2:rel:R']);
  assert.deepEqual(margins('C++'), []);
  assert.deepEqual(margins('Ez egy mondat – gondolatjellel, x-szel.'), []);
});

test('punctGlueOffsets glues .,:\'"!? after words and formulas without gluing opening quotes or after spaces', () => {
  const glue = (t, math) => punctGlueOffsets(t, math).map(i => `${t[i]}@${i}`);
  assert.deepEqual(glue('szó. másik, harmadik: "idézet"! \'teszt\'?'), ['.@3', ',@10', ':@20', '"@29', '!@30', "'@38", '?@39']);
  // after a formula (\ufffc at index 0), punctuation is glued; after a non-math inline node (not in mathOffsets), it is not
  assert.deepEqual(glue('\ufffc, \ufffc.', new Set([0, 3])), [',@1', '.@4']);
  assert.deepEqual(glue('\ufffc,', new Set()), []);
  // leading punctuation or punctuation after space / opening bracket is not glued
  assert.deepEqual(glue('. "hello" ("a")'), ['"@8', '"@13']);
});

test('degree signs in prose text keep crisp spacing in 30°, 30°-os, 20 °C, 45° + 45°, and unspaced equations', () => {
  // No spurious spaces or operator margins on degree units / Hungarian suffixes / Celsius
  assert.deepEqual(kinds('30°'), []);
  assert.deepEqual(margins('30°'), []);
  assert.deepEqual(kinds('30°-os'), []);
  assert.deepEqual(margins('30°-os'), []);
  assert.deepEqual(kinds('20 °C'), []);
  assert.deepEqual(margins('20 °C'), []);
  // Symmetric TeX spacing around binary/relational operators with degree signs
  assert.deepEqual(kinds('45° + 45°'), ['45°:bin', '45°_+:bin']);
  assert.deepEqual(kinds('α = 90°'), ['α:rel', 'α_=:rel']);
  assert.deepEqual(kinds('sin 30°'), ['sin:op']);
  assert.deepEqual(margins('45°+45°=90°'), ['+@3:bin:LR', '=@7:rel:LR']);
  assert.deepEqual(margins('45˚+45˚=90˚'), ['+@3:bin:LR', '=@7:rel:LR']);
});

test('makeFont writes accurate symmetric hmtx leftSideBearing/rightSideBearing for degree glyphs', async () => {
  const { parse } = await import('opentype.js');
  const { makeFont } = await import('../src/symbols.js');
  const degPath = '350 533C350 619 286 686 203 686C118 686 50 619 50 534C50 448 116 380 200 380C284 380 350 447 350 533M293 533C293 479 252 437 200 437C149 437 106 480 106 533C106 586 148 629 202 629C252 629 293 586 293 533';
  const chars = { 0xB0: [0.686, -0.38, 0.4, { p: degPath }] };
  const font = makeFont(chars, chars, 0.97);
  assert.ok(font, 'symbol font built');
  const parsed = parse(font.toArrayBuffer());
  for (const ch of ['°', '˚', 'º']) {
    const g = parsed.charToGlyph(ch);
    const m = g.getMetrics();
    assert.ok(Math.abs(g.leftSideBearing - Math.round(m.xMin)) <= 1, `${ch} hmtx leftSideBearing matches xMin`);
    assert.ok(Math.abs(m.leftSideBearing - m.rightSideBearing) <= 1, `${ch} has symmetric left and right sidebearings`);
  }
});

// Prezi: a drawn (not edited) text box gets the same spacing as the editor's decorations (src/prezi/textview.js)
const { mathSpacing } = await import('../src/editor/symbolSpacing.js');
const cls = t => mathSpacing(t).sort((a, b) => a.at - b.at).map(s => `${s.at}:${s.cls}${s.style ? '|' + s.style : ''}`);
test('a drawn text box gets the same spaces and margins as the editor', () => {
  assert.deepEqual(cls('y = −3'), ['1:msp-rel', '3:msp-rel']);
  assert.deepEqual(cls('log x'), ['3:msp-op']);
  assert.deepEqual(cls('a=1'), ['1:mso-rel|margin-left:0.2778em;margin-right:0.2778em;']);
  assert.deepEqual(cls('x =2'), ['1:msp-rel', '2:mso-rel|margin-right:0.2778em;']);
  assert.deepEqual(cls('3x+2'), ['2:mso-bin|margin-left:0.2222em;margin-right:0.2222em;']);
  for (const t of ['e-mail', 'x-szel', 'szöveg – szöveg', '2026-12-04', 'katalógus', '50%-os', 'x ', ' x']) assert.deepEqual(mathSpacing(t), [], t);
});
