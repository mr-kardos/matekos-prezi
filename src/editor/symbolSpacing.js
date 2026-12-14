// A space typed next to a mathematical sign in the text ("x = 2", "a + b", "log x") is as wide as TeX makes it in a
// formula, whatever the text font's own space is (see SPACE_KINDS in src/symbols.js). Only the look changes: the
// document keeps its ordinary spaces (search, copy, export see them as they are).
import { Extension } from '@tiptap/core';
import { Plugin, PluginKey } from '@tiptap/pm/state';
import { Decoration, DecorationSet } from '@tiptap/pm/view';

const REL = '=<>≤≥≠≈≡∼≅∝∈∉⊂⊃⊆⊇→←↔⇒⇐⇔↦∣∥⊥';
const BIN = '+−±∓×÷⋅·∘∪∩∖∧∨';
const UNARY = '+−-±∓';
const GLUE_PUNCT = '.,:\'"!?’”';
const FN = /(?<![\p{L}\d])(?:log|lg|ln|sin|cos|tg|ctg|tan|cot|exp|lim|max|min|arcsin|arccos|arctg|arcctg|sh|ch|th|cth|sgn)$/u;
const isSp = c => c === ' ' || c === '\u00a0';
const kindOf = c => !c ? null : REL.includes(c) ? 'rel' : BIN.includes(c) ? 'bin' : null;
const isLeftOp = c => !!c && (/[\p{L}\d]/u.test(c) || ')]}|°˚′″‴%\ufffc'.includes(c));
const isRightOp = c => !!c && (/[\p{L}\d]/u.test(c) || '([{|°˚\ufffc'.includes(c));
const isGluePrev = c => !!c && !/\s/u.test(c) && !'([{„«'.includes(c);
// TeX's \thickmuskip (5/18 em) around relations and \medmuskip (4/18 em) around binary operators
const OP_EM = { rel: '0.2778em', bin: '0.2222em' };
/** The spaces of a text that get a TeX width: [{at, kind}] (at: index in the text). */
export function mathSpaces(text) {
  const out = [];
  for (let i = 0; i < text.length; i++) {
    if (!isSp(text[i])) continue;
    let a = kindOf(text[i - 1] || ''), b = kindOf(text[i + 1] || '');
    // ASCII hyphen flanked by spaces ("a - b") acts as a binary minus; hyphenated words ("x-szel") stay untouched
    if (!a && text[i - 1] === '-' && isSp(text[i - 2] || '')) a = 'bin';
    if (!b && text[i + 1] === '-' && isSp(text[i + 2] || '')) b = 'bin';
    if (a === 'rel' || b === 'rel') out.push({ at: i, kind: 'rel' });
    else if (a || b) out.push({ at: i, kind: 'bin' });
    else if (FN.test(text.slice(Math.max(0, i - 8), i)) && /[\p{L}\d(]/u.test(text[i + 1] || '')) out.push({ at: i, kind: 'op' });
  }
  return out;
}
/** Unspaced math operators in normal text ("x=2", "a+b", "x =2") that need TeX horizontal margins on any side
 *  without a space, so they match TeX renders without doubling up existing spaces or breaking unary signs / prose. */
export function mathOpMargins(text) {
  const out = [];
  for (let i = 0; i < text.length; i++) {
    const c = text[i], prev = text[i - 1] || '', next = text[i + 1] || '';
    if (REL.includes(c)) {
      const left = !isSp(prev) && isLeftOp(prev);
      const right = !isSp(next) && (isRightOp(next) || (!!next && UNARY.includes(next) && isRightOp(text[i + 2] || '')));
      if (left || right) out.push({ at: i, kind: 'rel', left, right });
    } else if (BIN.includes(c)) {
      if (prev === c || next === c) continue;                     // e.g. "C++"
      let j = i - 1;
      while (j >= 0 && isSp(text[j])) j--;
      if (!isLeftOp(text[j] || '')) continue;                     // unary sign ("−3", "y = −3", "(-2)", "+5")
      const hasRight = isSp(next) || isRightOp(next) || (!!next && UNARY.includes(next) && isRightOp(text[i + 2] || ''));
      const left = !isSp(prev) && isLeftOp(prev) && hasRight;
      const right = !isSp(next) && isRightOp(next);
      if (left || right) out.push({ at: i, kind: 'bin', left, right });
    }
  }
  return out;
}
/** Indices of punctuation characters (.,:'"!?’”) that immediately follow a word or formula and must never wrap alone onto a new line. */
export function punctGlueOffsets(text, mathOffsets = null) {
  const out = [];
  for (let i = 1; i < text.length; i++) {
    if (!GLUE_PUNCT.includes(text[i])) continue;
    const prev = text[i - 1];
    if (prev === '\ufffc') {
      if (!mathOffsets || mathOffsets.has(i - 1)) out.push(i);
    } else if (isGluePrev(prev)) {
      out.push(i);
    }
  }
  return out;
}
const wjWidget = pos => Decoration.widget(pos, () => {
  const s = document.createElement('span');
  s.className = 'wj';
  s.textContent = '\u2060';
  return s;
}, { side: -1, key: 'wj', ignoreSelection: true });
function blockDecos(node, pos) {
  // the text of the block with every inline node (formula, picture, tab) as one character that is never a sign
  const text = node.textBetween(0, node.content.size, undefined, '\ufffc'), out = [];
  const mathOffsets = new Set();
  node.forEach((child, offset) => { if (child.type.name === 'math') mathOffsets.add(offset); });
  for (const s of mathSpaces(text)) out.push(Decoration.inline(pos + 1 + s.at, pos + 2 + s.at, { class: 'msp-' + s.kind }));
  for (const op of mathOpMargins(text)) {
    const w = OP_EM[op.kind];
    const style = (op.left ? `margin-left:${w};` : '') + (op.right ? `margin-right:${w};` : '');
    out.push(Decoration.inline(pos + 1 + op.at, pos + 2 + op.at, { class: 'mso-' + op.kind, style }));
  }
  for (const at of punctGlueOffsets(text, mathOffsets)) out.push(wjWidget(pos + 1 + at));
  return out;
}
function build(doc) {
  const decos = [];
  doc.descendants((n, pos) => { if (n.isTextblock) { decos.push(...blockDecos(n, pos)); return false; } return true; });
  return DecorationSet.create(doc, decos);
}
const key = new PluginKey('symbolSpacing');
export const SymbolSpacing = Extension.create({
  name: 'symbolSpacing',
  addProseMirrorPlugins() {
    return [new Plugin({
      key,
      state: {
        init: (c, st) => build(st.doc),
        apply(tr, set) {
          if (!tr.docChanged) return set;
          set = set.map(tr.mapping, tr.doc);
          // only the text blocks the change touched are looked at again
          const touched = [];
          tr.mapping.maps.forEach((m, i) => m.forEach((s, e, ns, ne) => {
            let a = ns, b = ne;
            for (let j = i + 1; j < tr.mapping.maps.length; j++) { a = tr.mapping.maps[j].map(a, -1); b = tr.mapping.maps[j].map(b, 1); }
            touched.push([a, b]);
          }));
          const size = tr.doc.content.size;
          for (const [a, b] of touched) {
            tr.doc.nodesBetween(Math.max(0, Math.min(a, size)), Math.max(0, Math.min(b, size)), (n, pos) => {
              if (!n.isTextblock) return true;
              set = set.remove(set.find(pos, pos + n.nodeSize)).add(tr.doc, blockDecos(n, pos));
              return false;
            });
          }
          return set;
        }
      },
      props: { decorations(st) { return key.getState(st); } }
    })];
  }
});
/** Prezi: the same spacing for a drawn (not edited) text box – [{at, cls, style}] for the spaces and the signs, as the
 *  decorations above give them (the word joiners come from punctGlueOffsets). */
export function mathSpacing(text) {
  return [...mathSpaces(text).map(s => ({ at: s.at, cls: 'msp-' + s.kind, style: '' })),
    ...mathOpMargins(text).map(op => ({ at: op.at, cls: 'mso-' + op.kind, style: (op.left ? `margin-left:${OP_EM[op.kind]};` : '') + (op.right ? `margin-right:${OP_EM[op.kind]};` : '') }))];
}
