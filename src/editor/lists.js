// Lists: bullet and numbered lists (symbols, pictures, numbering styles), their markers, changing the level of
// exactly the selected items, joining lists that meet, and the room for the widest symbol.
import { Extension, wrappingInputRule } from '@tiptap/core';
import { Plugin, PluginKey, TextSelection } from '@tiptap/pm/state';
import { Decoration, DecorationSet } from '@tiptap/pm/view';
import { BulletList, OrderedList } from '@tiptap/extension-list';
import { numOrNull } from './shared.js';


/* ------------------------------------------------------------------ */
/* Lists with custom symbol / picture bullets and numbering styles     */
/* ------------------------------------------------------------------ */
function legacyBullet(el) {
  const v = el.style && el.style.getPropertyValue('--bullet');
  if (!v) return '';
  try { return JSON.parse(v.trim().replace(/^'|'$/g, '"')); } catch (e) { return v.replace(/["']/g, ''); }
}
export const KvBulletList = BulletList.extend({
  // typing "- " at the start of a line starts a list; "+ " and "* " do not (they are ordinary signs in maths)
  addInputRules() { return [wrappingInputRule({ find: /^\s*(-)\s$/, type: this.type })]; },
  addAttributes() {
    return {
      ...this.parent?.(),
      bulletChar: { default: '', parseHTML: el => el.getAttribute('data-bullet') || legacyBullet(el) || '', renderHTML: a => a.bulletChar ? { 'data-bullet': a.bulletChar } : {} },
      bulletImage: { default: '', parseHTML: el => el.getAttribute('data-bullet-img') || '', renderHTML: a => a.bulletImage ? { 'data-bullet-img': a.bulletImage } : {} },
      // hanging indent of the whole list (all levels): the text starts this far from its symbol, and an inner
      // list's symbol stands where the outer text starts – so the gaps are equal on every level
      gap: { default: null, parseHTML: el => numOrNull(el.getAttribute('data-gap')), renderHTML: a => a.gap ? { 'data-gap': a.gap, style: `--gap:${a.gap}cm` } : {} },
      bulletSize: { default: 0.9, parseHTML: el => numOrNull(el.getAttribute('data-bullet-size')) ?? 0.9, renderHTML: a => a.bulletImage ? { 'data-bullet-size': a.bulletSize } : {} }
    };
  }
});
/* Hyphenation: invisible "may break here" points (soft hyphens) inside words, shown as decorations – the document's
   text is never changed. The app adds them to the words that stand at the start of a line (src/main.js); a word that
   is edited loses its points and gets new ones when it is laid out again. */

export const KvOrderedList = OrderedList.extend({
  addInputRules() { return []; },
  addAttributes() {
    return {
      ...this.parent?.(),
      // hanging indent of the whole list (all levels): the text starts this far from its symbol, and an inner
      // list's symbol stands where the outer text starts – so the gaps are equal on every level
      gap: { default: null, parseHTML: el => numOrNull(el.getAttribute('data-gap')), renderHTML: a => a.gap ? { 'data-gap': a.gap, style: `--gap:${a.gap}cm` } : {} },
      numStyle: { default: null, parseHTML: el => el.getAttribute('data-num') || null, renderHTML: a => a.numStyle ? { 'data-num': a.numStyle } : {} },
      cont: { default: false, parseHTML: el => el.getAttribute('data-cont') === '1', renderHTML: a => a.cont ? { 'data-cont': '1' } : {} },
      // numbering started again on purpose ("Számozás újrakezdése" / a start number set): never joined to the list before it
      restart: { default: false, parseHTML: el => el.getAttribute('data-restart') === '1', renderHTML: a => a.restart ? { 'data-restart': '1' } : {} }
    };
  }
});

export function ordinal(n, style) {
  const alpha = (k, up) => { let s = ''; while (k > 0) { k--; s = String.fromCharCode(97 + k % 26) + s; k = Math.floor(k / 26); } return up ? s.toUpperCase() : s; };
  const roman = (k, up) => { const t = [[1000, 'm'], [900, 'cm'], [500, 'd'], [400, 'cd'], [100, 'c'], [90, 'xc'], [50, 'l'], [40, 'xl'], [10, 'x'], [9, 'ix'], [5, 'v'], [4, 'iv'], [1, 'i']]; let s = ''; for (const [v, r] of t) while (k >= v) { s += r; k -= v; } return up ? s.toUpperCase() : s; };
  switch (style) {
    case 'decimal-paren': return n + ')';
    case 'lower-alpha': return alpha(n) + ')';
    case 'upper-alpha': return alpha(n, true) + '.';
    case 'lower-roman': return roman(n) + '.';
    case 'upper-roman': return roman(n, true) + '.';
    default: return n + '.';
  }
}
const DEFAULT_BULLETS = ['•', '◦', '▪'];
/** Default list symbol and numbering of the document template (Normál stílus). */
export const listDefaults = { bullet: '•', num: 'decimal', img: null };   // img: the template's picture symbol (Matekos végtelen)
const bulletAt = depth => depth % 3 === 0 ? (listDefaults.img ? '•' : (listDefaults.bullet || '•')) : DEFAULT_BULLETS[depth % 3];
/** Real (measurable, printable) list markers, rendered as widgets at the start of each item's first line. */
export const ListMarkers = Extension.create({
  name: 'listMarkers',
  addProseMirrorPlugins() {
    const build = doc => {
      const decos = [];
      /** carry: markers of outer items whose first line is the first line of a nested list (same-line nesting) */
      const walk = (node, pos, depth, carry) => {
        const ends = {};                              // last number of the lists on this level, per numbering style
        node.forEach((child, off) => {
          const cpos = pos + off + 1;
          if (child.type.name === 'bulletList' || child.type.name === 'orderedList') {
            const ordered = child.type.name === 'orderedList';
            const sty = child.attrs.numStyle || listDefaults.num;
            const start = ordered ? (child.attrs.cont ? (ends[sty] ?? 0) + 1 : (child.attrs.start ?? 1)) : 1;
            if (ordered) { let n = 0; child.forEach(it => { if (!it.attrs.ghost) n++; }); if (n > 0) ends[sty] = start + n - 1; }
            let real = -1;                           // holder items are not counted
            child.forEach((item, ioff) => {
              if (!item.attrs.ghost) real++;
              const idx = Math.max(0, real);
              const ipos = cpos + 1 + ioff;          // position of listItem
              const first = item.firstChild;
              const mk = {
                key: ordered ? 'o' + ordinal(start + idx, child.attrs.numStyle || listDefaults.num)
                  : child.attrs.bulletImage ? 'i' + child.attrs.bulletSize + child.attrs.bulletImage.length + child.attrs.bulletImage.slice(-24)
                    : 'b' + (child.attrs.bulletChar || bulletAt(depth)) + (!child.attrs.bulletChar && depth % 3 === 0 && listDefaults.img ? 'img' : ''),
                text: ordered ? ordinal(start + idx, child.attrs.numStyle || listDefaults.num) : (child.attrs.bulletImage || (!child.attrs.bulletChar && depth % 3 === 0 && listDefaults.img)) ? null : (child.attrs.bulletChar || bulletAt(depth)),
                img: !ordered && child.attrs.bulletImage ? child.attrs.bulletImage : (!ordered && !child.attrs.bulletChar && depth % 3 === 0 && listDefaults.img) || null,
                size: child.attrs.bulletImage ? (child.attrs.bulletSize || 0.9) : 0.7
              };
              const here = idx === 0 && carry ? carry : [];
              // all the text of the item's first line bold -> the symbol bold too
              let allBold = false;
              if (first && first.isTextblock && first.textContent.trim()) { allBold = true; first.descendants(c => { if (c.isText && c.text.trim() && !c.marks.some(m => m.type.name === 'bold')) allBold = false; }); }
              mk.bold = allBold;
              // the size and colour the item's text starts with (set on that text itself): the symbol takes them
              if (first && first.isTextblock) for (let k = 0; k < first.childCount; k++) {
                const c = first.child(k); if (c.isText && !c.text.trim()) continue;
                const ts = c.marks.find(m => m.type.name === 'textStyle');
                if (ts) { mk.fs = ts.attrs.fontSize || ''; mk.col = ts.attrs.color || ''; }
                break;
              }
              // an item that starts with an empty line and a list: the nested list's first item shares the line
              const sameLine = !!item.attrs.sameLine && first && first.isTextblock && !first.content.size && item.childCount > 1 && /List$/.test(item.child(1).type.name);
              if (sameLine) {
                decos.push(Decoration.node(ipos + 1, ipos + 1 + first.nodeSize, { class: 'lm-collapsed' }));
                walk(item, ipos, depth + 1, [...here.map(m => ({ ...m, up: m.up + 1 })), { ...mk, up: 1 }]);
                return;
              }
              if (item.attrs.ghost) { walk(item, ipos, depth + 1, null); return; }
              if (first && first.isTextblock) {
                for (const m of [{ ...mk, up: 0 }, ...here]) {
                  decos.push(Decoration.widget(ipos + 2, () => {
                    const s = document.createElement('span');
                    s.className = 'lm' + (m.up ? ' lm-up' : '') + (m.bold ? ' lm-b' : '');
                    if (m.up) s.style.setProperty('--up', m.up);
                    if (m.fs) s.style.fontSize = m.fs;
                    if (m.col) s.style.color = m.col;
                    s.contentEditable = 'false';
                    if (m.img) { const im = document.createElement('img'); im.src = m.img; im.alt = ''; im.style.height = m.size + 'em'; s.appendChild(im); }
                    else s.textContent = m.text;
                    return s;
                  }, { side: -1, key: m.key + '|' + m.up + (m.bold ? 'b' : '') + '|' + (m.fs || '') + '|' + (m.col || ''), ignoreSelection: true }));
                }
              }
              walk(item, ipos, depth + 1, null);
            });
          } else if (!child.isTextblock && child.childCount) walk(child, cpos, depth, null);
        });
      };
      walk(doc, -1, 0, null);
      return DecorationSet.create(doc, decos);
    };
    return [new Plugin({
      key: new PluginKey('listMarkers'),
      state: {
        init: (_, state) => build(state.doc),
        apply: (tr, old, _o, state) => tr.docChanged || tr.getMeta('listDefaults') ? build(state.doc) : old
      },
      props: { decorations(state) { return this.getState(state); } }
    })];
  }
});


/* ------------------------------------------------------------------ */
/* Lists: changing the level of exactly the selected items (as Word)   */
/* The list is flattened to (level, item) pairs, the levels of the     */
/* selected items change, and the list is built again: other items –   */
/* also the ones nested under a selected item – keep their level, and  */
/* every item keeps its own symbol / numbering format.                 */
/* ------------------------------------------------------------------ */
export const ListItemAttrs = Extension.create({
  name: 'listItemAttrs',
  addGlobalAttributes() {
    return [{ types: ['listItem'], attributes: {
      sameLine: { default: false, keepOnSplit: false, parseHTML: el => el.getAttribute('data-same') === '1', renderHTML: a => a.sameLine ? { 'data-same': '1' } : {} },
      // an invisible holder item: lets the first item of a list stand one level deeper
      ghost: { default: false, keepOnSplit: false, parseHTML: el => el.hasAttribute('data-ghost'), renderHTML: a => a.ghost ? { 'data-ghost': '1' } : {} }
    } }];
  },
  addProseMirrorPlugins() {
    const isEmptyGhostPara = $p => $p.depth >= 2 && $p.parent.isTextblock && !$p.parent.content.size
      && $p.node($p.depth - 1).type.name === 'listItem' && !!$p.node($p.depth - 1).attrs.ghost && $p.index($p.depth - 1) === 0;
    return [new Plugin({
      appendTransaction(trs, oldState, state) {
        if (trs.some(t => t.docChanged)) {
          let docTr = null;
          state.doc.descendants((n, pos) => {
            if (n.type.name === 'listItem' && n.attrs.ghost && n.firstChild && n.firstChild.content.size > 0) {
              if (!docTr) docTr = state.tr;
              docTr.setNodeMarkup(pos, undefined, { ...n.attrs, ghost: false });
            }
          });
          if (docTr) return docTr;
        }
        const sel = state.selection;
        if (sel.empty && sel instanceof TextSelection && isEmptyGhostPara(sel.$from)) {
          const forward = sel.from >= oldState.selection.from;
          const tryDir = dir => {
            let cur = sel;
            for (let step = 0; step < 10; step++) {
              const $f = cur.$from;
              const edge = dir > 0 ? Math.min(state.doc.content.size, $f.after($f.depth)) : Math.max(0, $f.before($f.depth - 1));
              let cand = null;
              try { cand = TextSelection.near(state.doc.resolve(edge), dir); } catch (e) { return null; }
              if (!cand || cand.from === cur.from) return null;
              if (!isEmptyGhostPara(cand.$from)) return cand;
              cur = cand;
            }
            return null;
          };
          const next = tryDir(forward ? 1 : -1) || tryDir(forward ? -1 : 1);
          if (next && next.from !== sel.from) {
            return state.tr.setSelection(next).setMeta('addToHistory', false);
          }
        }
        return null;
      }
    })];
  }
});
const isList = n => n && (n.type.name === 'bulletList' || n.type.name === 'orderedList');
const isTableCell = n => n && (n.type.name === 'tableCell' || n.type.name === 'tableHeader');
/** Depth of the outermost list enclosing $pos within its nearest table cell (or document root). Returns 0 if not in a list. */
export function outerListDepth($pos) {
  let stop = 0;
  for (let d = $pos.depth; d > 0; d--) {
    if (isTableCell($pos.node(d))) { stop = d; break; }
  }
  for (let d = stop + 1; d <= $pos.depth; d++) {
    if (isList($pos.node(d))) return d;
  }
  return 0;
}
/** Number of enclosing list ancestors around $pos, stopping at any tableCell / tableHeader boundary. */
export function listNestingDepth($pos) {
  let count = 0;
  for (let d = $pos.depth; d > 0; d--) {
    const n = $pos.node(d);
    if (isTableCell(n)) break;
    if (isList(n)) count++;
  }
  return count;
}
function flatten(list, level, out, pos) {
  list.forEach((li, off) => {
    const liPos = pos + 1 + off, content = [], tail = [], subs = [], tailRanges = [];
    const contentStart = liPos + 1;
    let seenSub = false;
    li.forEach((c, o) => {
      const cp = liPos + 1 + o;
      if (isList(c)) { seenSub = true; subs.push([c, cp]); }
      else if (seenSub) { tail.push(c); tailRanges.push([cp, cp + c.nodeSize]); }
      else content.push(c);
    });
    if (!li.attrs.ghost) {
      out.push({
        level, type: list.type, attrs: list.attrs, listRef: list, itemAttrs: li.attrs,
        content, tail, tailRanges, from: liPos, start: contentStart,
        end: subs.length ? subs[0][1] : liPos + li.nodeSize - 1
      });
    }
    for (const [sub, sp] of subs) flatten(sub, level + 1, out, sp);
  });
}
const sameAttrs = (a, b) => ['bulletChar', 'bulletImage', 'bulletSize', 'numStyle', 'gap'].every(k => (a[k] ?? null) === (b[k] ?? null));
function rebuild(items, schema) {
  let i = 0;
  const build = level => {
    const lists = []; let cur = null;
    while (i < items.length && items[i].level >= level) {
      const it = items[i];
      if (it.level === level) {
        const explicitStart = it.type.name === 'orderedList' && (it.attrs.restart || (it.attrs.start != null && it.attrs.start !== 1));
        const sameList = cur && cur.type === it.type && sameAttrs(cur.attrs, it.attrs)
          && (cur.ghostOnly || !explicitStart || cur.listRef === it.listRef);
        if (!sameList) {
          const attrs = { ...it.attrs };
          const prevSameRef = it.listRef != null && lists.some(l => l.listRef === it.listRef);
          if (prevSameRef && it.type.name === 'orderedList') {
            attrs.start = 1; attrs.restart = false; attrs.cont = true;
          } else if (cur && it.type.name === 'orderedList' && !explicitStart && lists.some(l => l.type === it.type && sameAttrs(l.attrs, it.attrs))) {
            attrs.cont = true;
          }
          cur = { type: it.type, attrs, items: [], listRef: it.listRef, ghostOnly: false }; lists.push(cur);
        } else if (cur.ghostOnly) {
          cur.attrs = { ...it.attrs };
          cur.listRef = it.listRef;
          cur.ghostOnly = false;
        }
        cur.items.push({ attrs: { ...it.itemAttrs }, content: [...it.content], tail: [...it.tail], src: it });
        i++;
      } else {
        if (!cur) {
          const gAttrs = it.type.name === 'orderedList' ? { ...it.attrs, start: 1, restart: false, cont: false } : { ...it.attrs };
          cur = { type: it.type, attrs: gAttrs, items: [{ attrs: { ghost: true }, content: [schema.nodes.paragraph.create()], tail: [] }], listRef: null, ghostOnly: true };
          lists.push(cur);
        }
        const subs = build(level + 1);
        cur.items[cur.items.length - 1].content.push(...subs);
      }
    }
    return lists.map(l => l.type.create(l.attrs, l.items.map(x => {
      const kids = [...x.content, ...(x.tail || [])];
      const finalKids = kids.length ? kids : [schema.nodes.paragraph.create()];
      let attrs = x.attrs;
      if (attrs && attrs.sameLine && !(finalKids.length > 1 && finalKids[0].isTextblock && !finalKids[0].content.size && isList(finalKids[1]))) {
        attrs = { ...attrs, sameLine: false };
      }
      return schema.nodes.listItem.create(attrs, finalKids);
    })));
  };
  return build(0);
}
/** Change the level of the selected list items by delta (+1 / -1). Returns false when not in a list or nothing changes. */
export function changeListLevel(view, delta) {
  const st = view.state, { $from, from, to } = st.selection;
  const d = outerListDepth($from);
  if (!d) return false;
  const outer = $from.node(d), outerPos = $from.before(d);
  if (to > outerPos + outer.nodeSize) return false;
  const items = []; flatten(outer, 0, items, outerPos);
  // the selected items: their own content (not their nested items) touches the selection
  const sel = items.filter(it => (it.end >= from && it.start <= to) || it.tailRanges.some(([a, b]) => b >= from && a <= to));
  if (!sel.length) return false;
  for (const it of items) it.newLevel = it.level;
  for (const it of sel) {
    it.newLevel = Math.max(0, it.level + delta);
    // keep the symbol it shows now (a default bullet would otherwise change with the level)
    if (it.newLevel !== it.level && it.type.name === 'bulletList' && !it.attrs.bulletChar && !it.attrs.bulletImage) it.attrs = { ...it.attrs, bulletChar: bulletAt(it.level) };
  }
  // a list cannot skip a level: an item is at most one level deeper than the one before it
  // the items after a moved one keep their level; holder items fill any gap above a deeper first item
  if (items.every(it => it.newLevel === it.level)) return false;
  // an item moving to another level takes the format (numbering / symbol) of the items already on that level
  const moved = new Set(sel.filter(it => it.newLevel !== it.level));
  for (const it of moved) {
    const i = items.indexOf(it);
    let nb = null;
    for (let k = i - 1; k >= 0; k--) { const o = items[k]; if (o.newLevel < it.newLevel) break; if (o.newLevel === it.newLevel && !moved.has(o)) { nb = o; break; } }
    if (!nb) for (let k = i + 1; k < items.length; k++) { const o = items[k]; if (o.newLevel < it.newLevel) break; if (o.newLevel === it.newLevel && !moved.has(o)) { nb = o; break; } }
    if (nb) { it.type = nb.type; it.attrs = { ...nb.attrs }; it.listRef = nb.listRef; }
    else if (it.type.name === 'orderedList') { it.attrs = { ...it.attrs, start: 1, cont: false, restart: false }; it.listRef = null; }
  }
  for (const it of items) it.level = it.newLevel;
  const nodes = rebuild(items, st.schema);
  // selection: same offset inside the same item
  const locate = pos => {
    for (let idx = 0; idx < items.length; idx++) {
      const it = items[idx];
      if (it.start <= pos && pos <= it.end) return { idx, tailIdx: -1, off: pos - it.start };
      for (let ti = 0; ti < it.tailRanges.length; ti++) {
        const [a, b] = it.tailRanges[ti];
        if (a <= pos && pos <= b) return { idx, tailIdx: ti, off: pos - a };
      }
    }
    return null;
  };
  const locA = locate(st.selection.anchor), locH = locate(st.selection.head);
  const tr = st.tr.replaceWith(outerPos, outerPos + outer.nodeSize, nodes);
  const placed = [];
  const walk = (n, p) => n.forEach((c, o) => {
    const cp = p + 1 + o;
    if (c.type.name === 'listItem') {
      if (!c.attrs.ghost) {
        const tailStarts = [];
        let seenSub = false;
        c.forEach((g, go) => {
          if (isList(g)) seenSub = true;
          else if (seenSub) tailStarts.push(cp + 1 + go);
        });
        placed.push({ head: cp + 1, li: c, cp, tailStarts });
      }
      c.forEach((g, go) => { if (isList(g)) walk(g, cp + 1 + go); });
    }
  });
  let p = outerPos; for (const n of nodes) { walk(n, p); p += n.nodeSize; }
  const resolveLoc = loc => {
    if (!loc || !placed[loc.idx]) return null;
    const pl = placed[loc.idx];
    if (loc.tailIdx < 0) return pl.head + loc.off;
    if (pl.tailStarts[loc.tailIdx] != null) return pl.tailStarts[loc.tailIdx] + loc.off;
    const it = items[loc.idx];
    const childIdx = pl.li.childCount - it.tail.length + loc.tailIdx;
    if (childIdx >= 0 && childIdx < pl.li.childCount) {
      let off = 0;
      for (let k = 0; k < childIdx; k++) off += pl.li.child(k).nodeSize;
      return pl.cp + 1 + off + loc.off;
    }
    return null;
  };
  try {
    const A = resolveLoc(locA), H = resolveLoc(locH);
    if (A != null && H != null) tr.setSelection(TextSelection.create(tr.doc, A, H));
  } catch (e) { /* keep the mapped selection */ }
  view.dispatch(tr.scrollIntoView());
  return true;
}

/** Backspace in an empty item of an inner list: the item goes, everything else keeps its level (renumbered). */
export function deleteEmptyListItem(view) {
  const st = view.state, sel = st.selection;
  if (!sel.empty) return false;
  const $f = sel.$from;
  if ($f.parent.content.size || listNestingDepth($f) < 2) return false;
  const li = $f.node($f.depth - 1);
  if (li.type.name !== 'listItem' || li.childCount !== 1) return false;
  const d = outerListDepth($f);
  if (!d) return false;
  const outer = $f.node(d), outerPos = $f.before(d);
  const items = []; flatten(outer, 0, items, outerPos);
  const k = items.findIndex(it => it.start <= sel.from && sel.from <= it.end);
  if (k < 0 || items[k].level === 0) return false;
  const prev = k - 1;
  items.splice(k, 1);
  const nodes = rebuild(items, st.schema);
  const tr = st.tr.replaceWith(outerPos, outerPos + outer.nodeSize, nodes);
  // cursor: end of the previous item's text
  const starts = []; const walk = (n, p) => n.forEach((c, o) => { const cp = p + 1 + o; if (c.type.name === 'listItem') { if (!c.attrs.ghost) starts.push([cp, c]); c.forEach((g, go) => { if (isList(g)) walk(g, cp + 1 + go); }); } });
  let p = outerPos; for (const n of nodes) { walk(n, p); p += n.nodeSize; }
  const t = starts[Math.max(0, prev)];
  if (t) { let endPos = t[0] + 1; t[1].forEach((c, o) => { if (!isList(c)) endPos = t[0] + 1 + o + c.nodeSize - 1; }); try { tr.setSelection(TextSelection.create(tr.doc, endPos)); } catch (e) { /* mapped */ } }
  view.dispatch(tr.scrollIntoView());
  return true;
}


/* ------------------------------------------------------------------ */
/* Lists that end up right next to each other (e.g. an item added in   */
/* the middle and deleted again) become one list again – their        */
/* numbering goes on instead of starting from 1                        */
/* ------------------------------------------------------------------ */
export const ListJoin = Extension.create({
  name: 'listJoin',
  addProseMirrorPlugins() {
    return [new Plugin({
      appendTransaction(trs, oldState, state) {
        if (!trs.some(t => t.docChanged) || trs.some(t => t.getMeta('history$'))) return null;
        const hasRealItem = list => { let ok = false; list.forEach(it => { if (!it.attrs.ghost) ok = true; }); return ok; };
        const joins = [];
        const scan = (n, start) => {          // start: position of n's first child
          let prev = null;
          n.forEach((c, off) => {
            const cp = start + off;
            if (prev && /^(orderedList|bulletList)$/.test(c.type.name) && prev.type === c.type) {
              const a = prev.attrs, b = c.attrs;
              const same = c.type.name === 'orderedList'
                ? (a.numStyle || listDefaults.num) === (b.numStyle || listDefaults.num)
                  && (a.gap ?? null) === (b.gap ?? null)
                  && !b.restart
                  && (b.cont ? (a.cont || hasRealItem(prev)) : (b.start == null || b.start === 1))
                : (a.bulletChar || '') === (b.bulletChar || '') && (a.bulletImage || '') === (b.bulletImage || '') && (a.bulletSize ?? 0.9) === (b.bulletSize ?? 0.9) && (a.gap ?? null) === (b.gap ?? null);
              if (same) joins.push(cp);
            }
            prev = c;
            if (!c.isTextblock && !c.isLeaf) scan(c, cp + 1);
          });
        };
        scan(state.doc, 0);
        if (!joins.length) return null;
        const tr = state.tr;
        for (const j of joins.reverse()) { try { tr.join(tr.mapping.map(j)); } catch (e) { /* leave it */ } }
        return tr.docChanged ? tr : null;
      }
    })];
  }
});

/* ---------- lists: the room for the symbol grows with the widest symbol of the list (big letters, "10.") ------
   Every line of every item then starts at the same place, and the next level's symbol stands exactly where the
   text of this level starts (like a hanging indent of that width). The room is never smaller than the list's own
   setting (0,8 cm by default). */
const CM_PX = 96 / 2.54;
/** Collect only the markers belonging to listEl itself (excluding nested .lm-up markers from outer lists,
 *  and including this list's own carried .lm-up markers rendered inside same-line inner lists). */
function ownListMarkers(listEl) {
  const out = [];
  for (const li of listEl.querySelectorAll(':scope > li')) {
    const first = li.firstElementChild;
    if (!first) continue;
    if (first.classList.contains('lm-collapsed')) {
      let curLi = li, depth = 0;
      while (curLi) {
        const sub = curLi.querySelector(':scope > ul, :scope > ol');
        const subLi = sub && sub.querySelector(':scope > li');
        if (!subLi) break;
        depth++;
        const subFirst = subLi.firstElementChild;
        if (subFirst && !subFirst.classList.contains('lm-collapsed')) {
          for (const m of subFirst.querySelectorAll(':scope > .lm.lm-up')) {
            if (+m.style.getPropertyValue('--up') === depth) out.push(m);
          }
          break;
        }
        curLi = subLi;
      }
    } else {
      for (const m of first.querySelectorAll(':scope > .lm:not(.lm-up)')) out.push(m);
    }
  }
  return out;
}
export function neededGapPx(listEl, scale = 1, gapCm = null) {
  let need = 0;
  for (const lm of ownListMarkers(listEl)) {
    const r = document.createRange(); r.selectNodeContents(lm);
    const w = r.getBoundingClientRect().width / (scale || 1), fs = parseFloat(getComputedStyle(lm).fontSize) || 16;
    if (w) need = Math.max(need, w + 0.3 * fs);
  }
  return Math.round(Math.max((gapCm ?? 0.8) * CM_PX, need) * 100) / 100;
}
/** The same for a drawn (not edited) text. */
export function fitListGapsDOM(root, scale = 1) {
  for (const l of root.querySelectorAll('ul, ol')) l.style.setProperty('--gap', neededGapPx(l, scale, numOrNull(l.getAttribute('data-gap'))) + 'px');
}
/** Every list is measured again (the template or the fonts changed the look of the list symbols). */
let gapEpoch = 0;
export function invalidateListGaps() { gapEpoch++; }
export const ListGapFit = Extension.create({
  name: 'listGapFit',
  addOptions() { return { getScale: () => 1 }; },
  addProseMirrorPlugins() {
    const ext = this, key = new PluginKey('listGapFit');
    return [new Plugin({
      key,
      state: { init: () => DecorationSet.empty, apply(tr, old) { const m = tr.getMeta(key); return m || old.map(tr.mapping, tr.doc); } },
      props: { decorations(st) { return key.getState(st); } },
      view(view) {
        let raf = 0, cache = new WeakMap(), cacheScale = 0, cacheEpoch = gapEpoch;
        const run = () => {
          raf = 0; if (!view.dom.isConnected) return;
          const sc = ext.options.getScale() || 1, decos = [];
          // measured widths are kept per list (the same list node = the same content); measured again only when its
          // symbols changed (numbering going on from an earlier list), the zoom, the template or the fonts changed
          if (sc !== cacheScale || cacheEpoch !== gapEpoch) { cache = new WeakMap(); cacheScale = sc; cacheEpoch = gapEpoch; }
          let stale = false;
          view.state.doc.descendants((n, pos) => {
            if (n.type.name !== 'bulletList' && n.type.name !== 'orderedList') return;
            const dom = view.nodeDOM(pos); if (!dom || !dom.querySelectorAll) return;
            const sig = ownListMarkers(dom).map(m => m.textContent + m.style.fontSize).join('|');
            let c = cache.get(n);
            if (!c || c.sig !== sig) { c = { sig, v: neededGapPx(dom, sc, n.attrs.gap) + 'px' }; cache.set(n, c); }
            if (dom.style.getPropertyValue('--gap').trim() !== c.v) stale = true;      // a list drawn again (e.g. its setting changed)
            decos.push(Decoration.node(pos, pos + n.nodeSize, { style: `--gap:${c.v}` }));
          });
          // the decorations already in place follow every change: a new set only when something is really different
          const cur = key.getState(view.state);
          const same = !stale && cur.find().length === decos.length && decos.every(d => cur.find(d.from, d.to).some(o => o.from === d.from && o.to === d.to && o.type.attrs.style === d.type.attrs.style));
          if (!same) {
            view.dispatch(view.state.tr.setMeta(key, DecorationSet.create(view.state.doc, decos)).setMeta('addToHistory', false));
            // the text of a list starts elsewhere now: its tabs and the page breaks are laid out again
            view.dom.dispatchEvent(new CustomEvent('kv-relayout'));
          }
        };
        const later = () => { if (!raf) raf = requestAnimationFrame(run); };
        later();
        return { update(v, prev) { if (v.state.doc !== prev.doc || cacheEpoch !== gapEpoch) later(); }, destroy() { cancelAnimationFrame(raf); } };
      }
    })];
  }
});
