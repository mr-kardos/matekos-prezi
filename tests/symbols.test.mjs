// Mathematical signs in the text get the spacing TeX gives them in a formula (src/editor/symbolSpacing.js).
import test from 'node:test';
import assert from 'node:assert/strict';
import { mathSpacing, mathSpaces } from '../src/editor/symbolSpacing.js';

const cls = t => mathSpacing(t).sort((a, b) => a.at - b.at).map(s => s.at + ':' + s.cls);

test('a space at the start or the end of a text is an ordinary space (it gave the cursor and the line another height)', () => {
  assert.deepEqual(mathSpaces('x '), []);
  assert.deepEqual(mathSpaces(' x'), []);
  assert.deepEqual(mathSpaces('szöveg szöveg'), []);
});

test('typed spaces next to signs get the TeX widths', () => {
  assert.deepEqual(cls('y = −3'), ['1:msp-rel', '3:msp-rel']);
  assert.deepEqual(cls('a + b'), ['1:msp-bin', '3:msp-bin']);
  assert.deepEqual(cls('log x'), ['3:msp-op']);
});

test('signs typed without spaces get the room TeX gives them', () => {
  assert.deepEqual(cls('a=1'), ['1:msg msg-l-rel msg-r-rel']);
  assert.deepEqual(cls('3x+2=8'), ['2:msg msg-l-bin msg-r-bin', '4:msg msg-l-rel msg-r-rel']);
  assert.deepEqual(cls('y=−3'), ['1:msg msg-l-rel msg-r-rel']);          // the minus is the number's own
  assert.deepEqual(cls('(−3)'), []);
  assert.deepEqual(cls('−3+4'), ['2:msg msg-l-bin msg-r-bin']);
  assert.deepEqual(cls('a<=b'), ['1:msg msg-l-rel', '2:msg msg-r-rel']);   // no room between two relations
  assert.deepEqual(cls('f(x)=1, ha'), ['4:msg msg-l-rel msg-r-rel']);
  assert.deepEqual(cls('x≥0.'), ['1:msg msg-l-rel msg-r-rel']);
});

test('prose is not touched', () => {
  for (const t of ['e-mail', 'x-szel', 'szöveg – szöveg', '2026-12-04', 'katalógus', '50%-os']) assert.deepEqual(mathSpacing(t), [], t);
});
