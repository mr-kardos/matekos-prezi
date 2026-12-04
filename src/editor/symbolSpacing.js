// Mathematical signs in the text get the spacing TeX gives them in a formula (see SPACE_KINDS in src/symbols.js; from
// Matekos Doksi's math kit, extended): a space typed next to a sign is as wide as TeX makes it, and a sign typed without
// spaces ("a=1", "3x+2") gets that room on its sides (a margin) – thick beside a relation (= < ≤ → …), medium beside a
// binary operation (+ − × …), none for a leading sign (−3, "y = −3") or between two relations (<=). Only the look
// changes: the text keeps exactly what was typed (search, copy, export see it as it is).
import { Extension } from '@tiptap/core';
import { Plugin, PluginKey } from '@tiptap/pm/state';
import { Decoration, DecorationSet } from '@tiptap/pm/view';

const REL = '=<>≤≥≠≈≡∼≅∝∈∉⊂⊃⊆⊇→←↔⇒⇐⇔';
const BIN = '+−±∓×÷⋅·∘∪∩∖';
const FN = /(?<![\p{L}\d])(?:log|lg|ln|sin|cos|tg|ctg|tan|cot|exp|lim|max|min|arcsin|arccos|arctg|sgn)$/u;
const isSp = c => c === ' ' || c === ' ';
// (an empty string is no sign: ''.includes would say yes – that gave every space at the end of a text the sign width)
const kindOf = c => !c ? null : REL.includes(c) ? 'rel' : BIN.includes(c) ? 'bin' : null;
const OPEN = '([{', CLOSE = ')]},.;:!?';
/** The spaces of a text that get a TeX width: [{at, kind}] (at: index in the text). */
export function mathSpaces(text) {
  const out = [];
  for (let i = 0; i < text.length; i++) {
    if (!isSp(text[i])) continue;
    const a = kindOf(text[i - 1]), b = kindOf(text[i + 1]);
    if (a === 'rel' || b === 'rel') out.push({ at: i, kind: 'rel' });
    else if (a || b) out.push({ at: i, kind: 'bin' });
    else if (FN.test(text.slice(Math.max(0, i - 8), i)) && /[\p{L}\d(]/u.test(text[i + 1] || '')) out.push({ at: i, kind: 'op' });
  }
  return out;
}
/** Signs typed without a space beside them: [{at, l, r}] – the TeX room ('rel' | 'bin') each side needs, as TeX would put it. */
export function mathSigns(text) {
  const out = [];
  for (let i = 0; i < text.length; i++) {
    const k = kindOf(text[i]); if (!k) continue;
    const p = text[i - 1], n = text[i + 1];
    // a binary sign with nothing to act on before it is a sign of the number: −3, (−3), = −3, after a line's start
    if (k === 'bin') {
      let j = i - 1; while (j >= 0 && isSp(text[j])) j--;
      const before = text[j];
      if (j < 0 || OPEN.includes(before) || kindOf(before)) continue;
    }
    // no room between two relations (<=); after a relation a sign is the number's own (= −3) – the relation's room stays
    const l = p && !isSp(p) && !OPEN.includes(p) && !kindOf(p) ? k : null;
    const r = n && !isSp(n) && !CLOSE.includes(n) && kindOf(n) !== 'rel' && !(k === 'bin' && kindOf(n)) ? k : null;
    if (l || r) out.push({ at: i, l, r });
  }
  return out;
}
/** The classes for one text (spaces and signs): [{at, cls}]. */
export function mathSpacing(text) {
  return [...mathSpaces(text).map(s => ({ at: s.at, cls: 'msp-' + s.kind })),
    ...mathSigns(text).map(s => ({ at: s.at, cls: ['msg', s.l && 'msg-l-' + s.l, s.r && 'msg-r-' + s.r].filter(Boolean).join(' ') }))];
}
function blockDecos(node, pos) {
  // the text of the block with every inline node (formula, picture, tab) as one character that is never a sign
  const text = node.textBetween(0, node.content.size, undefined, '￼'), out = [];
  for (const s of mathSpacing(text)) out.push(Decoration.inline(pos + 1 + s.at, pos + 2 + s.at, { class: s.cls }));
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
