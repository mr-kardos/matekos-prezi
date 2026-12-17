// Formulas in the text: the formula node (drawn by MathJax), $…$ typed or pasted, TeX environments, the look a
// formula takes from the text around it.
import { Node } from '@tiptap/core';
import { Plugin, PluginKey, NodeSelection, TextSelection } from '@tiptap/pm/state';
import { Decoration, DecorationSet } from '@tiptap/pm/view';
import { CellSelection } from '@tiptap/pm/tables';
import { renderInto, isReady, mathReady, mathFontFromCSS, activeMathFont, uprightEI } from '../math.js';
/** Prezi: the presentation's math font is MathJax's main font (null = that one, whichever font it is). */
const mainOr = f => (f && f !== (activeMathFont() || 'bonum') ? f : null);


/* ------------------------------------------------------------------ */
/* Formulas                                                            */
/* ------------------------------------------------------------------ */
const mathKey = new PluginKey('mathTools');
const isBold = n => n.marks.some(m => m.type.name === 'bold');   // bold formulas: \boldsymbol
/* math font of the document's font set (template); null = Bonum, MathJax's main font */
let docMathFont = null;
export function setDocMathFont(key) { const k = mainOr(key); const ch = k !== docMathFont; docMathFont = k; return ch; }
/** Font and boldness of a formula, as in Matekos Prezi: from its own marks (the text formatting around it), else the template font. */
export function mathLook(n) {
  const ts = n.marks.find(m => m.type.name === 'textStyle');
  const own = ts && ts.attrs.fontFamily ? mathFontFromCSS(ts.attrs.fontFamily) : undefined;
  let font = own === undefined ? docMathFont : own;            // a text font without a math version: the document's math font
  if (own === null) font = docMathFont;
  return { font: mainOr(font), bold: isBold(n) };
}
/** The look from the page itself: the formula's text font and weight (marks, paragraph style, heading). */
export function lookOf(n, dom) {
  const base = mathLook(n);
  if (!dom || !dom.isConnected) return base;
  const cs = getComputedStyle(dom);
  const font = mainOr(mathFontFromCSS(cs.fontFamily) || docMathFont);
  return { font, bold: base.bold || (parseInt(cs.fontWeight, 10) || 400) >= 600 };
}
/** The look a formula gets at a place in the text (element there): font of the text, bold. */
export function lookAtDom(el, bold = false) {
  if (!el) return { font: mainOr(docMathFont), bold };
  const cs = getComputedStyle(el);
  const font = mainOr(mathFontFromCSS(cs.fontFamily) || docMathFont);
  return { font, bold: bold || (parseInt(cs.fontWeight, 10) || 400) >= 600 };
}
/** Formatting a new formula takes over: the marks in effect at the cursor (bold, colour, size, font…). */
export const marksAt = state => (state.storedMarks || state.selection.$from.marks()).filter(m => !['link', 'code'].includes(m.type.name));
const TEX_ENVS = 'align|alignat|aligned|flalign|eqnarray|gather|gathered|multline|equation|split|cases|array|matrix|pmatrix|bmatrix|Bmatrix|vmatrix|Vmatrix|smallmatrix';
const DOLLAR_RE = new RegExp(String.raw`(\\?)\$\$([^$]+?)\$\$|(\\?)\$([^$\s](?:[^$]*?[^$\s\\])?)\$(?!\d)|\\\((.+?)\\\)|\\\[([\s\S]+?)\\\]|\\begin\{((?:${TEX_ENVS})\*?)\}([\s\S]+?)\\end\{\7\}`, 'g');
const DOC_ENV_RE = /\\begin\{((?:align|alignat|flalign|eqnarray|gather|multline|equation|split)\*?)\}([\s\S]*?)\\end\{\1\}/g;
/** A pasted LaTeX environment -> the TeX of one formula: numbered document environments (align, gather, equation…)
 *  become their in-formula forms (aligned, gathered), without numbers and labels; the others stay as they are. */
export function envToTeX(env, body) {
  const b = body.replace(/\\(?:label|tag\*?)\{[^{}]*\}|\\(nonumber|notag)\b/g, '').trim(), name = env.replace(/\*$/, '');
  if (/^(align|alignat|flalign|eqnarray)$/.test(name)) return `\\begin{aligned}${name === 'alignat' ? b.replace(/^\{\d+\}/, '') : b}\\end{aligned}`;
  if (/^(gather|multline)$/.test(name)) return `\\begin{gathered}${b}\\end{gathered}`;
  if (name === 'equation') return b;
  if (name === 'split') return `\\begin{aligned}${b}\\end{aligned}`;
  return `\\begin{${env}}${body}\\end{${env}}`;
}
/** Normalize LaTeX document environments nested inside $$…$$ or \[…\] (e.g. $$\begin{align}…\end{align}$$). */
function normalizeEnvsInTeX(tex) {
  let s = String(tex || '').trim(), prev, guard = 0;
  while (s !== prev && guard++ < 10) {
    prev = s;
    s = s.replace(DOC_ENV_RE, (_, env, body) => envToTeX(env, body));
  }
  return s;
}
/** Merge cursor marks (`here`) with a pasted text node's own marks (`own`), preserving own marks and non-conflicting textStyle attrs. */
function mergeMarks(here, own) {
  if (!here.length) return own;
  if (!own.length) return here;
  const out = [...own];
  for (const hm of here) {
    const idx = out.findIndex(m => m.type === hm.type);
    if (idx < 0) {
      out.push(hm);
    } else if (hm.type.name === 'textStyle') {
      const mergedAttrs = { ...hm.attrs };
      for (const [k, v] of Object.entries(out[idx].attrs)) {
        if (v != null && v !== '') mergedAttrs[k] = v;
      }
      out[idx] = hm.type.create(mergedAttrs);
    }
  }
  return out;
}

function cellPosAround(doc, pos) {
  const $p = doc.resolve(pos);
  for (let d = $p.depth; d > 0; d--) { const r = $p.node(d).type.spec.tableRole; if (r === 'cell' || r === 'header_cell') return $p.before(d); }
  return null;
}

export const MathNode = Node.create({
  name: 'math',
  group: 'inline',
  inline: true,
  atom: true,
  selectable: true,
  draggable: false,
  addOptions() { return { onEdit: null, onRendered: null, onPreview: null }; },
  addAttributes() {
    return {
      tex: { default: '', parseHTML: el => uprightEI(el.getAttribute('data-tex') || '') },   // pasted: e, i always italic
      display: { default: false, parseHTML: el => el.getAttribute('data-display') === '1' || el.classList.contains('disp') },
      wrap: { default: false, parseHTML: el => el.getAttribute('data-wrap') === '1' }
    };
  },
  parseHTML() { return [{ tag: 'span[data-tex]' }]; },
  renderHTML({ node }) {
    // only used for the clipboard: the TeX as text inside, so a formula copied into Word, Google Docs, an e-mail…
    // arrives as its TeX instead of disappearing (pasted back here, the span is read by its attributes only)
    return ['span', { class: 'math' + (node.attrs.display ? ' disp' : '') + (node.attrs.wrap ? ' wrap' : ''), 'data-tex': node.attrs.tex, 'data-display': node.attrs.display ? '1' : '0', ...(node.attrs.wrap ? { 'data-wrap': '1' } : {}) }, node.attrs.display ? `$$${node.attrs.tex}$$` : `$${node.attrs.tex}$`];
  },
  renderText({ node }) { return node.attrs.display ? `$$${node.attrs.tex}$$` : `$${node.attrs.tex}$`; },
  addNodeView() {
    const ext = this;
    return ({ node, getPos, editor }) => {
      let cur = node;
      const dom = document.createElement('span');
      dom.contentEditable = 'false';
      const paint = () => {
        dom.className = 'math' + (cur.attrs.wrap ? ' wrap' : '') + (dom._sel ? ' ProseMirror-selectednode' : '');
        dom.setAttribute('data-tex', cur.attrs.tex);
        const lk = lookOf(cur, dom); dom._lk = lk.font + '|' + lk.bold;
        renderInto(dom, cur.attrs.tex, false, () => ext.options.onRendered && ext.options.onRendered(), lk.bold, !!cur.attrs.wrap, lk.font);
        // once on the page: take the font / weight of the paragraph style around it (e.g. a bold heading)
        if (!dom.isConnected) requestAnimationFrame(() => { const l2 = lookOf(cur, dom); if (dom.isConnected && l2.font + '|' + l2.bold !== dom._lk) paint(); });
      };
      paint();
      // Mouse: click = select the formula; click on its left/right edge = cursor before/after it;
      // press and drag = select text (or table cells) starting at the formula; double click = edit.
      dom.addEventListener('mousedown', e => {
        if (e.button !== 0) return;
        if (e.detail === 3) {                      // triple click inside a table: select the whole cell
          const pos = getPos(), view = editor.view;
          const cell = typeof pos === 'number' ? cellPosAround(view.state.doc, pos) : null;
          if (cell != null) { e.preventDefault(); view.dispatch(view.state.tr.setSelection(CellSelection.create(view.state.doc, cell))); }
          return;
        }
        if (e.detail > 1) return;
        e.preventDefault();
        const view = editor.view, pos = getPos();
        if (typeof pos !== 'number') return;
        const r = dom.getBoundingClientRect();
        const edge = Math.max(3, Math.min(r.width * 0.22, 9));
        const zone = e.clientX < r.left + edge ? 'before' : e.clientX > r.right - edge ? 'after' : 'node';
        const anchor = e.clientX < r.left + r.width / 2 ? pos : pos + cur.nodeSize;
        // set the selection first, then focus without scrolling (focusing first would jump to the old cursor)
        const doc0 = view.state.doc;
        const first = e.shiftKey ? TextSelection.create(doc0, view.state.selection.anchor, zone === 'before' ? pos : pos + cur.nodeSize)
          : zone === 'node' ? NodeSelection.create(doc0, pos) : TextSelection.create(doc0, zone === 'before' ? pos : pos + cur.nodeSize);
        view.dispatch(view.state.tr.setSelection(first));
        if (!view.hasFocus()) view.dom.focus({ preventScroll: true });
        if (e.shiftKey) return;
        const anchorCell = cellPosAround(view.state.doc, pos);
        const sx = e.clientX, sy = e.clientY;
        let moved = false;
        const mv = ev => {
          if (!moved && Math.hypot(ev.clientX - sx, ev.clientY - sy) < 4) return;
          moved = true;
          const hit = view.posAtCoords({ left: ev.clientX, top: ev.clientY });
          if (!hit) return;
          const doc = view.state.doc;
          const headCell = cellPosAround(doc, hit.pos);
          try {
            if (anchorCell != null && headCell != null && headCell !== anchorCell) view.dispatch(view.state.tr.setSelection(CellSelection.create(doc, anchorCell, headCell)));
            else view.dispatch(view.state.tr.setSelection(TextSelection.create(doc, anchor, hit.pos)));
          } catch (err) { /* position not selectable */ }
        };
        const up = () => { removeEventListener('mousemove', mv); removeEventListener('mouseup', up); };
        addEventListener('mousemove', mv); addEventListener('mouseup', up);
      });
      dom.addEventListener('dblclick', e => {
        e.preventDefault(); e.stopPropagation();
        const pos = typeof getPos === 'function' ? getPos() : null;
        if (pos != null && ext.options.onEdit) ext.options.onEdit(pos, cur);
      });
      return {
        dom,
        update(n) {
          if (n.type !== cur.type) return false;
          const lk = lookOf(n, dom);
          const changed = n.attrs.tex !== cur.attrs.tex || n.attrs.display !== cur.attrs.display || n.attrs.wrap !== cur.attrs.wrap || (lk.font + '|' + lk.bold) !== dom._lk;
          cur = n;
          if (changed) paint();
          return true;
        },
        selectNode() { dom._sel = true; dom.classList.add('ProseMirror-selectednode'); },
        deselectNode() { dom._sel = false; dom.classList.remove('ProseMirror-selectednode'); },
        ignoreMutation: () => true,
        stopEvent: e => e.type === 'mousedown' || e.type === 'mouseup' || e.type === 'click' || e.type === 'dblclick' || e.type === 'dragstart'
      };
    };
  },
  addKeyboardShortcuts() {
    return {
      'Mod-m': () => { this.options.onEdit && this.options.onEdit(null, null); return true; },
      'Mod-M': () => { this.options.onEdit && this.options.onEdit(null, null); return true; }
    };
  },
  addProseMirrorPlugins() {
    const ext = this;
    const type = this.type;
    const nearMath = state => {
      const sel = state.selection;
      if (!sel.empty || !(sel instanceof TextSelection)) return false;
      const $p = sel.$from;
      return ($p.nodeBefore && $p.nodeBefore.type === type) || ($p.nodeAfter && $p.nodeAfter.type === type);
    };
    return [new Plugin({
      key: mathKey,
      // Pasted text: $…$, $$…$$, \(…\) and \[…\] become formulas immediately
      appendTransaction(trs, oldState, state) {
        const paste = trs.find(tr => tr.getMeta('uiEvent') === 'paste' || tr.getMeta('paste'));
        if (!paste) return null;
        let from = Infinity, to = -Infinity;
        trs.forEach((tr, ti) => tr.steps.forEach((step, si) => {
          step.getMap().forEach((a, b, s0, e0) => {
            let s = s0, en = e0;
            for (let k = si + 1; k < tr.steps.length; k++) { s = tr.steps[k].getMap().map(s, -1); en = tr.steps[k].getMap().map(en, 1); }
            for (let t = ti + 1; t < trs.length; t++) { s = trs[t].mapping.map(s, -1); en = trs[t].mapping.map(en, 1); }
            from = Math.min(from, s); to = Math.max(to, en);
          });
        }));
        if (!(to > from)) return null;
        const hits = [];
        state.doc.nodesBetween(Math.max(0, from), Math.min(state.doc.content.size, to), (n, pos) => {
          if (!n.isText) return;
          DOLLAR_RE.lastIndex = 0; let m;
          while ((m = DOLLAR_RE.exec(n.text))) {
            if (m[1] === '\\' || m[3] === '\\') continue;                 // \$ stays a dollar sign
            let fullLen = m[0].length, body = m[8];
            // Balance nested same-name environments (e.g. nested pmatrix)
            if (m[7] !== undefined) {
              const escEnv = m[7].replace(/\*/g, '\\*');
              const tagRe = new RegExp(`\\\\(begin|end)\\{${escEnv}\\}`, 'g');
              tagRe.lastIndex = m.index;
              let depth = 0, tm, endAt = -1, openEnd = m.index + (`\\begin{${m[7]}}`).length;
              while ((tm = tagRe.exec(n.text))) {
                depth += tm[1] === 'begin' ? 1 : -1;
                if (depth === 0) { endAt = tm.index; fullLen = tm.index + tm[0].length - m.index; DOLLAR_RE.lastIndex = tm.index + tm[0].length; break; }
              }
              if (endAt >= openEnd) body = n.text.slice(openEnd, endAt);
            }
            const display = m[2] !== undefined || m[6] !== undefined || m[7] !== undefined;
            const rawTex = m[7] !== undefined ? envToTeX(m[7], body) : (m[2] ?? m[4] ?? m[5] ?? m[6] ?? '');
            const tex = uprightEI(display ? normalizeEnvsInTeX(rawTex) : rawTex).trim();
            if (tex) hits.push({ from: pos + m.index, to: pos + m.index + fullLen, tex, display, marks: n.marks });
          }
        });
        if (!hits.length) return null;
        // pasted formulas merge cursor formatting with any marks already on the pasted text
        const here = marksAt(oldState);
        const tr = state.tr;
        for (const h of hits.reverse()) tr.replaceWith(h.from, h.to, type.create({ tex: h.tex, display: h.display, wrap: true }, null, mergeMarks(here, h.marks)));
        return tr;
      },
      props: {
        // $…$ and $$…$$ become formulas the moment the closing $ is typed
        handleTextInput(view, from, to, text) {
          if (text !== '$') return false;
          const $from = view.state.doc.resolve(from);
          if (!$from.parent.isTextblock || $from.parent.type.spec.code) return false;
          const before = $from.parent.textBetween(0, $from.parentOffset, undefined, '\ufffc') + '$';
          let m = before.match(/(?:^|[^\\])\$\$([^$\ufffc]+?)\$\$$/), display = true, start;
          if (m && m[1].trim()) start = from - (m[1].length + 3);
          else {
            m = before.match(/(?:^|[^\\$])\$([^$\s\ufffc](?:[^$\ufffc]*?[^$\s\\\ufffc])?)\$$/);
            if (!m) return false;
            display = false; start = from - (m[1].length + 1);
          }
          const tex = display ? normalizeEnvsInTeX(m[1]) : m[1];
          const tr = view.state.tr.replaceWith(start, to, type.create({ tex, display, wrap: true }, null, marksAt(view.state)));
          tr.setSelection(TextSelection.create(tr.doc, start + 1));
          view.dispatch(tr.scrollIntoView());
          return true;
        },
        decorations(state) {
          const sel = state.selection, decos = [];
          // formulas inside a text selection are highlighted exactly like the text around them
          if (!sel.empty && !(sel instanceof NodeSelection)) {
            state.doc.nodesBetween(sel.from, sel.to, (n, pos) => {
              if (n.type === type && pos >= sel.from && pos + n.nodeSize <= sel.to) decos.push(Decoration.node(pos, pos + n.nodeSize, { class: 'in-sel' }));
            });
          }
          // (the visible cursor next to a formula is drawn as an overlay by the app, so nothing in the text changes)
          return decos.length ? DecorationSet.create(state.doc, decos) : null;
        },
        attributes(state) { return nearMath(state) ? { class: 'math-caret' } : {}; }
      },
      view() {
        return {
          update(view) {
            if (!ext.options.onPreview) return;
            const sel = view.state.selection;
            if (!sel.empty || !view.hasFocus()) return ext.options.onPreview(null);
            const $p = sel.$from;
            if (!$p.parent.isTextblock) return ext.options.onPreview(null);
            const before = $p.parent.textBetween(0, $p.parentOffset, undefined, '\ufffc');
            const m = before.match(/(?:^|[^\\$])(?:\$\$\s*([^$\ufffc]+)|\$([^$\s\ufffc][^$\ufffc]*))$/);
            const tex = m ? (m[1] ?? m[2] ?? '').trim() : '';
            if (!tex) return ext.options.onPreview(null);
            ext.options.onPreview({ tex, coords: view.coordsAtPos(sel.from) });
          },
          destroy() { ext.options.onPreview && ext.options.onPreview(null); }
        };
      }
    })];
  }
});
export { isReady as mathIsReady, mathReady };

