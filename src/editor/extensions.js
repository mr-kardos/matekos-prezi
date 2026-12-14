import { Extension, Node, Mark, mergeAttributes, InputRule } from '@tiptap/core';
import { Fragment } from '@tiptap/pm/model';
import { Plugin, PluginKey, TextSelection } from '@tiptap/pm/state';
import { Decoration, DecorationSet } from '@tiptap/pm/view';
import { layoutTabs } from '../tabs.js';
import { numOrNull } from './shared.js';
import { changeListLevel, deleteEmptyListItem, listNestingDepth } from './lists.js';


/* ------------------------------------------------------------------ */
/* Paragraph formatting: spacing, indents, line height, line shading   */
/* ------------------------------------------------------------------ */
const ruleVars = (k, v) => { const [w, c] = String(v).split(' '); return `--r${k}w:${parseFloat(w) || 0.75}pt;--r${k}c:${c || '#111111'}`; };
export const ParaFormat = Extension.create({
  name: 'paraFormat',
  addGlobalAttributes() {
    const css = (key, name, prop, unit) => ({
      default: null,
      parseHTML: el => numOrNull(el.getAttribute('data-' + name)),
      renderHTML: a => a[key] == null ? {} : { style: `${prop}:${a[key]}${unit}`, ['data-' + name]: a[key] }
    });
    return [{
      types: ['paragraph', 'heading'],
      attributes: {
        lineHeight: {
          default: null,
          parseHTML: el => { const v = el.style.lineHeight; return v && /^[\d.]+$/.test(v) ? +v : numOrNull(el.getAttribute('data-lh')); },
          renderHTML: a => a.lineHeight ? { style: `line-height:${a.lineHeight}`, 'data-lh': a.lineHeight } : {}
        },
        spaceBefore: css('spaceBefore', 'sb', '--sb', 'pt'),
        spaceAfter: css('spaceAfter', 'sa', '--sa', 'pt'),
        indentLeft: css('indentLeft', 'il', 'margin-left', 'cm'),
        indentRight: css('indentRight', 'ir', 'margin-right', 'cm'),
        firstLine: {
          default: null,
          parseHTML: el => numOrNull(el.getAttribute('data-fl')),
          renderHTML: a => a.firstLine == null ? {} : { style: `text-indent:${a.firstLine}cm;--pl:${a.firstLine < 0 ? -a.firstLine : 0}cm`, 'data-fl': a.firstLine }
        },
        shade: {
          default: null,
          parseHTML: el => el.getAttribute('data-shade') || null,
          renderHTML: a => a.shade ? { class: 'shaded', style: `--shade:${a.shade}`, 'data-shade': a.shade } : {}
        },
        // no space between this paragraph and its neighbours of the same style (and between list items):
        // null = as the style says, true / false = set on this paragraph
        ctx: {
          default: null,
          parseHTML: el => el.getAttribute('data-ctx') === '1' ? true : el.getAttribute('data-ctx') === '0' ? false : null,
          renderHTML: a => a.ctx === true ? { 'data-ctx': '1' } : a.ctx === false ? { 'data-ctx': '0' } : {}
        },
        // null = as the paragraph style says (titles: kept with the next paragraph); true / false = set here
        keepNext: {
          default: null,
          parseHTML: el => el.getAttribute('data-kn') === '1' ? true : el.getAttribute('data-kn') === '0' ? false : null,
          renderHTML: a => a.keepNext === true ? { 'data-kn': '1' } : a.keepNext === false ? { 'data-kn': '0' } : {}
        },
        // a line of the table of contents (its heading's level): written and refreshed by the app
        toc: { default: null, parseHTML: el => numOrNull(el.getAttribute('data-toc')), renderHTML: a => a.toc ? { 'data-toc': a.toc } : {} },
        // the heading text the line was made from (refreshing keeps the line's own text and look while it matches)
        tocSrc: { default: null, parseHTML: el => el.getAttribute('data-tocsrc') || null, renderHTML: a => a.tocSrc ? { 'data-tocsrc': a.tocSrc } : {} },
        // tab stops: "hf" (centre + right of a header/footer) or JSON [{pos: cm, align: left|center|right}]
        tabStops: {
          default: null,
          parseHTML: el => el.getAttribute('data-tabs') || null,
          renderHTML: a => a.tabStops ? { 'data-tabs': typeof a.tabStops === 'string' ? a.tabStops : JSON.stringify(a.tabStops) } : {}
        },
        // margin-to-margin line above / below the paragraph: "width color", e.g. "0.75 #111111"
        ruleTop: { default: null, parseHTML: el => el.getAttribute('data-rt') || null, renderHTML: a => a.ruleTop ? { 'data-rt': a.ruleTop, style: ruleVars('t', a.ruleTop) } : {} },
        ruleBottom: { default: null, parseHTML: el => el.getAttribute('data-rb') || null, renderHTML: a => a.ruleBottom ? { 'data-rb': a.ruleBottom, style: ruleVars('b', a.ruleBottom) } : {} }
      }
    }];
  },
  addCommands() {
    return {
      setParaAttrs: attrs => ({ tr, state, dispatch }) => {
        for (const r of state.selection.ranges) state.doc.nodesBetween(r.$from.pos, r.$to.pos, (node, pos) => {
          if (node.type.name === 'paragraph' || node.type.name === 'heading') tr.setNodeMarkup(pos, undefined, { ...node.attrs, ...attrs });
        });
        if (dispatch) dispatch(tr);
        return true;
      },
      shiftIndent: delta => ({ tr, state, dispatch }) => {
        for (const r of state.selection.ranges) state.doc.nodesBetween(r.$from.pos, r.$to.pos, (node, pos) => {
          if (node.type.name === 'paragraph' || node.type.name === 'heading') {
            const v = Math.max(0, Math.round(((node.attrs.indentLeft || 0) + delta) * 100) / 100);
            tr.setNodeMarkup(pos, undefined, { ...node.attrs, indentLeft: v || null });
          }
        });
        if (dispatch) dispatch(tr);
        return true;
      }
    };
  }
});

export const hyphenKey = new PluginKey('hyphens');
const shyWidget = pos => Decoration.widget(pos, () => { const s = document.createElement('span'); s.className = 'shy'; s.textContent = '\u00AD'; return s; }, { side: -1, key: 'shy', ignoreSelection: true });
/** The whole word(s) around a changed range of a text block. */
function wordRange(doc, from, to) {
  const size = doc.content.size; from = Math.max(0, Math.min(from, size)); to = Math.max(from, Math.min(to, size));
  const $f = doc.resolve(from); if (!$f.parent.isTextblock) return [from, to];
  const start = $f.start(), text = $f.parent.textBetween(0, $f.parent.content.size, undefined, '\ufffc');
  let a = from - start, b = Math.min(text.length, to - start);
  while (a > 0 && /\p{L}/u.test(text[a - 1])) a--;
  while (b < text.length && /\p{L}/u.test(text[b])) b++;
  return [start + a, start + b];
}
export const Hyphens = Extension.create({
  name: 'hyphens',
  addProseMirrorPlugins() {
    return [new Plugin({
      key: hyphenKey,
      state: {
        init: () => DecorationSet.empty,
        apply(tr, set) {
          const m = tr.getMeta(hyphenKey);
          if (m && m.clear) return DecorationSet.empty;
          if (tr.docChanged) {
            set = set.map(tr.mapping, tr.doc);
            const drop = [];
            tr.mapping.maps.forEach((map, i) => map.forEach((os, oe, ns, ne) => {
              const rest = tr.mapping.slice(i + 1), [a, b] = wordRange(tr.doc, rest.map(ns, -1), rest.map(ne, 1));
              drop.push(...set.find(a, b));
            }));
            if (drop.length) set = set.remove(drop);
          }
          if (m && m.add) { const size = tr.doc.content.size; set = set.add(tr.doc, m.add.filter(p => p > 0 && p < size).map(shyWidget)); }
          return set;
        }
      },
      props: { decorations(st) { return hyphenKey.getState(st); } }
    })];
  }
});
/** Typing corrections: Hungarian quotation marks („ ”) for ", and a dash (–) for two hyphens. Never inside a formula
 *  that is being typed ($…), and Backspace right after a correction brings back what was typed. */
export const HunTyping = Extension.create({
  name: 'hunTyping',
  // a non-breaking space ("5 cm", "a) …" never split at a line end): Ctrl/⌘+Shift+Space, as in Word
  addKeyboardShortcuts() { return { 'Mod-Shift-Space': () => this.editor.commands.insertContent('\u00a0') }; },
  addInputRules() {
    const before = (state, pos) => { const $p = state.doc.resolve(pos); return $p.parent.textBetween(0, $p.parentOffset, undefined, '\ufffc'); };
    const inFormula = t => (t.replace(/\\\$/g, '').split('$').length - 1) % 2 === 1;
    return [
      new InputRule({ find: /"$/, handler: ({ state, range }) => {
        const t = before(state, range.from); if (inFormula(t)) return null;
        state.tr.insertText(!t || /[\s(\[{„–—-]$/.test(t) ? '„' : '”', range.from, range.to);
      } }),
      new InputRule({ find: /--$/, handler: ({ state, range }) => {
        const t = before(state, range.from); if (inFormula(t) || /-$/.test(t)) return null;
        state.tr.insertText('–', range.from, range.to);
      } })
    ];
  }
});
/* ------------------------------------------------------------------ */
/* Page break                                                          */
/* ------------------------------------------------------------------ */
export const PageBreak = Node.create({
  name: 'pageBreak',
  group: 'block',
  atom: true,
  selectable: true,
  parseHTML() { return [{ tag: 'div[data-pagebreak]' }]; },
  renderHTML({ HTMLAttributes }) { return ['div', mergeAttributes(HTMLAttributes, { class: 'pagebreak', 'data-pagebreak': '1' })]; },
  addCommands() {
    return { setPageBreak: () => ({ state, chain }) => {
      const $f = state.selection.$from;
      for (let d = $f.depth; d > 0; d--) if ($f.node(d).type.spec.tableRole) return false;
      return chain().insertContent([{ type: 'pageBreak' }, { type: 'paragraph' }]).run();
    } };
  },
  addKeyboardShortcuts() { return { 'Mod-Enter': () => this.editor.commands.setPageBreak() }; }
});

/* ------------------------------------------------------------------ */
/* Line shading: colours whole lines (any lines, not only paragraphs)  */
/* The mark only records which text is shaded; full-width bands are    */
/* drawn behind those lines by the layout code (src/shading.js).        */
/* ------------------------------------------------------------------ */
export const LineShade = Mark.create({
  name: 'lineShade',
  inclusive: true,
  addAttributes() { return { color: { default: '#dbe9ee', parseHTML: el => el.getAttribute('data-lshade') } }; },
  parseHTML() { return [{ tag: 'span[data-lshade]' }]; },
  renderHTML({ HTMLAttributes }) { return ['span', { 'data-lshade': HTMLAttributes.color }, 0]; }
});

/* ------------------------------------------------------------------ */
/* From Matekos Prezi: hanging indent in lists, letter spacing, caps   */
/* ------------------------------------------------------------------ */
/** Hanging indent inside lists: the whole paragraph moves right, the list symbol stays (more space after it). */
export const ListHang = Extension.create({
  name: 'listHang',
  addGlobalAttributes() {
    return [{ types: ['paragraph'], attributes: { hang: {
      default: null,
      parseHTML: el => { const v = parseFloat(el.getAttribute('data-hang')); return isFinite(v) ? v : null; },
      renderHTML: a => a.hang ? { 'data-hang': a.hang, style: `--hang:${a.hang}cm;padding-left:${a.hang}cm` } : {}
    } } }];
  }
});
/** Letter spacing as a text style: <span style="letter-spacing:…">. */
export const LetterSpacing = Extension.create({
  name: 'letterSpacing',
  addGlobalAttributes() {
    return [{ types: ['textStyle'], attributes: { letterSpacing: {
      default: null,
      parseHTML: el => el.style.letterSpacing || null,
      renderHTML: a => a.letterSpacing ? { style: `letter-spacing:${a.letterSpacing}` } : {}
    } } }];
  },
  addCommands() {
    return {
      setLetterSpacing: v => ({ chain }) => chain().setMark('textStyle', { letterSpacing: v }).run(),
      unsetLetterSpacing: () => ({ chain }) => chain().setMark('textStyle', { letterSpacing: null }).removeEmptyTextStyle().run()
    };
  }
});
/** All caps (only the look – the letters stay as typed). */
export const TextCase = Extension.create({
  name: 'textCase',
  addGlobalAttributes() {
    return [{ types: ['textStyle'], attributes: { textTransform: {
      default: null,
      parseHTML: el => el.style.textTransform === 'uppercase' ? 'uppercase' : null,
      renderHTML: a => a.textTransform ? { style: `text-transform:${a.textTransform}` } : {}
    } } }];
  },
  addCommands() {
    return {
      setUppercase: () => ({ chain }) => chain().setMark('textStyle', { textTransform: 'uppercase' }).run(),
      unsetUppercase: () => ({ chain }) => chain().setMark('textStyle', { textTransform: null }).removeEmptyTextStyle().run()
    };
  }
});

/* ------------------------------------------------------------------ */
/* Tabulators: a tab character jumps to the next tab stop              */
/* ------------------------------------------------------------------ */
export const TabNode = Node.create({
  name: 'tab',
  priority: 1000,                 // its Tab / Backspace rules come before the general list keys
  group: 'inline',
  inline: true,
  atom: true,
  selectable: false,
  parseHTML() { return [{ tag: 'span.tab' }]; },
  renderHTML() { return ['span', { class: 'tab' }]; },
  renderText() { return '\t'; },
  // the width is set by the tab layout; the editor must not treat that as a change of the text
  addNodeView() { return () => { const dom = document.createElement('span'); dom.className = 'tab'; dom.contentEditable = 'false'; return { dom, ignoreMutation: () => true }; }; },
  addProseMirrorPlugins() {
    const opts = this.options;
    return [new Plugin({ view: () => ({ update: (view, prev) => {
      if (view.state.doc === prev.doc || !view.dom.querySelector('span.tab')) return;
      // only the paragraphs the change touched (a tab depends on its own line only); the whole document is laid
      // out again by the pagination round that follows a pause
      const doc = view.state.doc, start = doc.content.findDiffStart(prev.doc.content);
      if (start == null) return;
      const end = prev.doc.content.findDiffEnd(doc.content);
      const to = Math.max(start, end ? end.b : doc.content.size);       // end.b: the end of the change in the new document
      const only = new Set();
      doc.nodesBetween(Math.max(0, start - 1), Math.min(doc.content.size, to + 1), (n, pos) => {
        if (!n.isTextblock) return true;
        const d = view.nodeDOM(pos); if (d && d.nodeType === 1) only.add(d);
        return false;
      });
      if (only.size) layoutTabs(view.dom, opts.getScale ? opts.getScale() : 1, null, only);
    } }) })];
  },
  addOptions() { return { getScale: () => 1 }; },
  addKeyboardShortcuts() {
    const listDeeperThanTable = state => {
      const $f = state.selection.$from;
      let liD = 0, tblD = 0;
      for (let d = $f.depth; d > 0; d--) {
        const n = $f.node(d);
        if (!liD && n.type.name === 'listItem') liD = d;
        if (!tblD && n.type.spec.tableRole === 'table') tblD = d;
      }
      return liD > tblD;
    };
    return {
      // in a list item, right after the symbol: the item moves one level in; anywhere else: a tab
      Tab: () => {
        const ed = this.editor;
        const { $from, empty } = ed.state.selection;
        if (listDeeperThanTable(ed.state) && (!empty || $from.parentOffset === 0)) { changeListLevel(ed.view, 1); return true; }
        if (ed.isActive('table')) { ed.commands.goToNextCell(1); return true; }       // no new rows from Tab
        // in a list: right after the symbol, on a selected formula or with several items selected -> one level in
        if (ed.isActive('listItem') && (!empty || $from.parentOffset === 0)) { changeListLevel(ed.view, 1); return true; }
        return ed.commands.insertContent({ type: 'tab' });
      },
      'Shift-Tab': () => {
        const ed = this.editor;
        if (listDeeperThanTable(ed.state)) { changeListLevel(ed.view, -1); return true; }
        if (ed.isActive('table')) { ed.commands.goToNextCell(-1); return true; }
        if (ed.isActive('listItem')) changeListLevel(ed.view, -1);
        return true;
      },
      Enter: () => {
        const ed = this.editor, { $from, empty } = ed.state.selection;
        if (!empty || !ed.isActive('listItem') || $from.parent.content.size) return false;
        const li = $from.node($from.depth - 1);
        if (!li || li.type.name !== 'listItem' || li.childCount !== 1 || listNestingDepth($from) < 2) return false;   // top level: the usual (leaves the list)
        return changeListLevel(ed.view, -1);
      },
      Backspace: () => {
        if (deleteEmptyListItem(this.editor.view)) return true;
        const st = this.editor.state, sel = st.selection;
        if (!sel.empty) return false;
        const $f = sel.$from, d = $f.depth - 1;
        if ($f.parentOffset !== 0 || d < 3) return false;
        if ($f.node(d).type.name !== 'listItem' || $f.index(d) !== 0) return false;
        const L2 = $f.node(d - 1); if (!/List$/.test(L2.type.name) || $f.index(d - 1) !== 0) return false;
        const LI1 = $f.node(d - 2); if (LI1.type.name !== 'listItem' || $f.index(d - 2) !== 1 || !LI1.attrs.sameLine) return false;
        const first = LI1.firstChild; if (!first || !first.isTextblock || first.content.size) return false;
        const inner = L2.firstChild, kids = [];
        inner.forEach(c => kids.push(c));
        if (L2.childCount > 1) { const rest = []; L2.forEach((c, o, i) => { if (i) rest.push(c); }); kids.push(L2.copy(Fragment.from(rest))); }
        LI1.forEach((c, o, i) => { if (i > 1) kids.push(c); });
        const liPos = $f.before(d - 2);
        const tr = st.tr.replaceWith(liPos, liPos + LI1.nodeSize, LI1.type.create({ ...LI1.attrs, sameLine: false }, kids));
        tr.setSelection(TextSelection.create(tr.doc, liPos + 2));
        this.editor.view.dispatch(tr.scrollIntoView());
        return true;
      },
      'Mod-l': () => this.editor.chain().focus().toggleSubscript().run(),
      'Mod-h': () => this.editor.chain().focus().toggleSuperscript().run(),
      // macOS hides the whole app on ⌘+H: there (and everywhere) ⌘/Ctrl+Shift+H too
      'Mod-Shift-h': () => this.editor.chain().focus().toggleSuperscript().run()
    };
  }
});

/* ------------------------------------------------------------------ */
/* Overriding the paragraph style: not bold / not italic / not         */
/* underlined text inside a style that is (e.g. a bold heading)        */
/* ------------------------------------------------------------------ */
export const FontOverrides = Extension.create({
  name: 'fontOverrides',
  addGlobalAttributes() {
    return [{ types: ['textStyle'], attributes: {
      fontWeight: { default: null, parseHTML: el => el.style.fontWeight || null, renderHTML: a => a.fontWeight ? { style: `font-weight:${a.fontWeight}` } : {} },
      fontStyle: { default: null, parseHTML: el => el.style.fontStyle || null, renderHTML: a => a.fontStyle ? { style: `font-style:${a.fontStyle}` } : {} },
      textDecoration: { default: null, parseHTML: el => el.style.textDecorationLine === 'none' ? 'none' : null, renderHTML: a => a.textDecoration ? { style: `text-decoration:${a.textDecoration}` } : {} }
    } }];
  },
  addProseMirrorPlugins() {
    // a paragraph with its own line shading: its own colour wins over the style's shading (see shading.js)
    const key = new PluginKey('fontOverridesOwnShade');
    const build = (doc, schema) => {
      const type = schema.marks.lineShade;
      if (!type) return DecorationSet.empty;
      const decos = [];
      doc.descendants((n, pos) => {
        if (!n.isTextblock) return true;
        let has = false;
        n.descendants(c => { if (!has && type.isInSet(c.marks)) has = true; return !has; });
        if (has) decos.push(Decoration.node(pos, pos + n.nodeSize, { class: 'own-shade' }));
        return false;
      });
      return decos.length ? DecorationSet.create(doc, decos) : DecorationSet.empty;
    };
    return [new Plugin({
      key,
      state: {
        init: (_, state) => build(state.doc, state.schema),
        apply: (tr, old, _oldState, newState) => tr.docChanged ? build(newState.doc, newState.schema) : old
      },
      props: { decorations(state) { return key.getState(state); } }
    })];
  }
});

/* ------------------------------------------------------------------ */
/* Comments: the commented text carries a mark (only an id – the look */
/* is drawn by the app on its own layer, never printed or exported)   */
/* ------------------------------------------------------------------ */
export const CommentMark = Mark.create({
  name: 'comment',
  inclusive: false,
  excludes: '',                 // several comments may cover the same text
  addAttributes() { return { id: { default: null, parseHTML: el => el.getAttribute('data-cmt'), renderHTML: a => ({ 'data-cmt': a.id }) } }; },
  parseHTML() { return [{ tag: 'span[data-cmt]' }]; },
  renderHTML({ HTMLAttributes }) { return ['span', HTMLAttributes, 0]; }
});


// the topical modules (everything is still imported from here)
export * from './lists.js';
export * from './tables.js';
export * from './mathNode.js';
export * from './pictures.js';
export * from './mathCaret.js';
