// A space typed next to a mathematical sign in the text ("x = 2", "a + b", "log x") is as wide as TeX makes it in a
// formula, whatever the text font's own space is (see SPACE_KINDS in src/symbols.js; the same as in Matekos Doksi). Only the look changes: the
// document keeps its ordinary spaces (search, copy, export see them as they are).
import { Extension } from '@tiptap/core';
import { Plugin, PluginKey } from '@tiptap/pm/state';
import { Decoration, DecorationSet } from '@tiptap/pm/view';

const REL = '=<>≤≥≠≈≡∼≅∝∈∉⊂⊃⊆⊇→←↔⇒⇐⇔';
const BIN = '+−±∓×÷⋅·∘∪∩∖';
const FN = /(?<![\p{L}\d])(?:log|lg|ln|sin|cos|tg|ctg|tan|cot|exp|lim|max|min|arcsin|arccos|arctg|sgn)$/u;
const isSp = c => c === ' ' || c === ' ';
const kindOf = c => REL.includes(c) ? 'rel' : BIN.includes(c) ? 'bin' : null;
/** The spaces of a text that get a TeX width: [{at, kind}] (at: index in the text). */
export function mathSpaces(text) {
  const out = [];
  for (let i = 0; i < text.length; i++) {
    if (!isSp(text[i])) continue;
    const a = kindOf(text[i - 1] || ''), b = kindOf(text[i + 1] || '');
    if (a === 'rel' || b === 'rel') out.push({ at: i, kind: 'rel' });
    else if (a || b) out.push({ at: i, kind: 'bin' });
    else if (FN.test(text.slice(Math.max(0, i - 8), i)) && /[\p{L}\d(]/u.test(text[i + 1] || '')) out.push({ at: i, kind: 'op' });
  }
  return out;
}
function blockDecos(node, pos) {
  // the text of the block with every inline node (formula, picture, tab) as one character that is never a sign
  const text = node.textBetween(0, node.content.size, undefined, '￼'), out = [];
  for (const s of mathSpaces(text)) out.push(Decoration.inline(pos + 1 + s.at, pos + 2 + s.at, { class: 'msp-' + s.kind }));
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
