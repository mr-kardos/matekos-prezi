// Formatting marks (the eye button, "Lektor mód"): green signs drawn ABOVE the text in their own layer – they never take
// space in the document, cannot be clicked and are never printed or exported. The same as in Matekos Doksi (src/marks.js
// there); Prezi: the signs grow with the text they belong to (opts.fit: --k = the text's size / 16 px, the normal text
// of a Doksi page), the labels only up to the size of 20 pt text (--kl), the ¶ of a paragraph ending in a formula stands after the formula's last piece, and the
// ¶ of an empty paragraph where its text would start (left, centre or right).
const SKIP = '.math,.lm,.pg-sp,.pg-spb,.pin-sp,.ibar,.isize,.ih,.mpending,.pagebreak,.tab,.icap,.wj,.math-caret';
const CONTENT_SKIP = '.lm,.pg-sp,.pg-spb,.pin-sp,.icap,.wj,.imgw.pinned,.imgw.wl,.imgw.wr';
const CM = 96 / 2.54;
const cm = px => (Math.round(px / CM * 100) / 100).toString().replace('.', ',');
const esc = s => String(s ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

let cellFilter = null;                  // td -> is it in the column the cursor is in
export function setCellFilter(fn) { cellFilter = fn; }

/** Measure the first visible content line box (client rect) of a paragraph/heading, skipping spacers and floated/pinned images. */
export function firstLineBox(b, range = document.createRange()) {
  if (!b) return null;
  for (let ch = b.firstChild; ch; ch = ch.nextSibling) {
    if (ch.nodeType === 1 && ch.matches(CONTENT_SKIP)) continue;
    range.selectNode(ch);
    for (const q of range.getClientRects()) {
      if (q.width > 0 || q.height > 0) return q;
    }
  }
  return null;
}

function collectFloats(editorDom, scale) {
  const left = [], right = [];
  for (const f of editorDom.querySelectorAll('.pin-sp, .imgw.wr:not(.pinned), .imgw.wl:not(.pinned)')) {
    if (f.closest('.hf,td,th')) continue;
    const isPin = f.classList.contains('pin-sp');
    const side = isPin ? f.style.float : (f.classList.contains('wr') ? 'right' : 'left');
    if (side !== 'left' && side !== 'right') continue;
    const fr = f.getBoundingClientRect();
    if (fr.width <= 0 || fr.height <= 0) continue;
    const fcs = isPin ? null : getComputedStyle(f);
    const mb = fcs ? (parseFloat(fcs.marginBottom) || 0) * scale : 0;
    const block = f.closest('p,h1,h2,h3');
    if (side === 'right') {
      const ml = fcs ? (parseFloat(fcs.marginLeft) || 0) * scale : 0;
      right.push({ left: fr.left - ml, top: fr.top, bottom: fr.bottom + mb, isPin, block });
    } else {
      const mr = fcs ? (parseFloat(fcs.marginRight) || 0) * scale : 0;
      left.push({ right: fr.right + mr, top: fr.top, bottom: fr.bottom + mb, isPin, block });
    }
  }
  return { left, right };
}

function isHiddenBlock(b, br) {
  return b.classList.contains('lm-collapsed')
    || (b.closest('li[data-ghost]') === b.parentElement && b === b.parentElement.firstElementChild && b.parentElement.hasAttribute('data-ghost'))
    || br.height < 1;
}

function renderBlockMarks(b, br, ctx, bSel, out) {
  const { X, Y, scale, col, styles, famLabel, blank, opts, range, floats } = ctx;
  const put = (cls, x, y, txt, extra = '') => out.push(`<span class="mk-${cls}" style="left:${x.toFixed(1)}px;top:${y.toFixed(1)}px;${extra}">${txt}</span>`);
  // Doksi: an indent that is not 0.8 cm is orange; Prezi leaves this out (opts.fit: slide lists are wider)
  const isNot08 = px => !opts.fit && Math.abs(px / CM - 0.8) > 0.02;

  // formulas inside this block: coloured background drawn first so other signs stay on top
  if (opts.math) for (const m of b.querySelectorAll('.math')) {
    for (const q of m.getClientRects()) if (q.width > 0 && q.height > 0) out.push(`<span class="mk-math" style="left:${X(q.left) - 1}px;top:${Y(q.top) - 1}px;width:${q.width / scale + 2}px;height:${q.height / scale + 2}px"></span>`);
  }

  if (opts.text) {
    // spaces
    const tw = document.createTreeWalker(b, NodeFilter.SHOW_TEXT, { acceptNode: t => t.parentElement && t.parentElement.closest(SKIP) ? NodeFilter.FILTER_REJECT : NodeFilter.FILTER_ACCEPT });
    while (tw.nextNode()) {
      const n = tw.currentNode, d = n.data;
      for (let i = 0; i < d.length; i++) {
        const c = d[i];
        if (c !== ' ' && c !== '\u00a0') continue;
        range.setStart(n, i); range.setEnd(n, i + 1);
        const r = range.getBoundingClientRect(); if (!r.width && !r.height) continue;
        put(c === ' ' ? 'sp' : 'nb', X(r.left + r.width / 2), Y(r.top + r.height / 2), c === ' ' ? '·' : '°');
      }
    }
    // tabs: "tab" and where they end (cm from the left margin)
    for (const t of b.querySelectorAll('span.tab')) {
      const r = t.getBoundingClientRect(), h = parseFloat(getComputedStyle(t.parentElement).fontSize) || 16;
      const end = t.dataset.stop ? String(+t.dataset.stop).replace('.', ',') : cm((r.right - col.left) / scale);
      const cls = 'tab' + (bSel ? ' mk-sel' : '') + (b.hasAttribute('data-tabs') ? ' diff' : '');
      put(cls, X(r.left), Y(r.bottom) - h * 0.45, `<s>tab</s><b>${end}</b>`, `width:${Math.max(18, r.width / scale)}px`);
    }
    // line breaks (Shift+Enter)
    const onlyFiller = !b.textContent.replace(/[\u200b\u2060]/g, '').length && !b.querySelector('.math, img:not(.ProseMirror-separator)') && b.querySelectorAll('br').length === 1;
    for (const brEl of b.querySelectorAll('br:not(.ProseMirror-trailingBreak)')) {
      if (brEl.closest(SKIP) || onlyFiller) continue;
      let r = null;
      const prev = brEl.previousSibling;
      if (prev && prev.nodeType === 3 && prev.data.length) { range.setStart(prev, prev.data.length - 1); range.setEnd(prev, prev.data.length); const q = range.getClientRects(); r = q[q.length - 1]; if (r) r = { left: r.right, top: r.top, height: r.height }; }
      if (!r) { const q = brEl.getClientRects()[0] || brEl.getBoundingClientRect(); r = { left: q.left, top: q.top, height: q.height || 16 }; }
      put('br', X(r.left) + 1, Y(r.top + r.height / 2), '↵');
    }
  }

  if (!(opts.text || opts.para)) return;

  // Collect content rects excluding list markers, pagination/pin spacers, and pinned/floated images so anchors never hijack ¶ or indent labels
  const rects = [];
  for (let ch = b.firstChild; ch; ch = ch.nextSibling) {
    if (ch.nodeType === 1 && ch.matches(CONTENT_SKIP)) continue;
    range.selectNode(ch);
    for (const q of range.getClientRects()) if (q.width > 0 || q.height > 0) rects.push(q);
  }
  const last = rects[rects.length - 1], cs = getComputedStyle(b);
  const pl = parseFloat(cs.paddingLeft) || 0, pr = parseFloat(cs.paddingRight) || 0;
  const pt = parseFloat(cs.paddingTop) || 0, lh = parseFloat(cs.lineHeight) || 20;
  let hasContent = false;
  for (let ch = b.firstChild; ch; ch = ch.nextSibling) {
    if (ch.nodeType === 3 && ch.data.length) { hasContent = true; break; }
    if (ch.nodeType === 1 && !ch.matches(CONTENT_SKIP + ',br.ProseMirror-trailingBreak')) { hasContent = true; break; }
  }
  let x, y;
  // a formula at the end of the paragraph: the sign goes after its last line's rightmost piece (a formula that may
  // break is one picture per line piece; pieces of one line have different heights – the line is the lowest one)
  let lastKid = b.lastChild;
  while (lastKid && ((lastKid.nodeType === 3 && !lastKid.data.length) || (lastKid.nodeType === 1 && lastKid.matches('br.ProseMirror-trailingBreak, img.ProseMirror-separator, .math-caret, .wj')))) lastKid = lastKid.previousSibling;
  const mathEnd = lastKid && lastKid.nodeType === 1 && lastKid.matches('.math') ? lastKid : null;
  const pieces = mathEnd ? [...mathEnd.querySelectorAll('mjx-container > svg')].map(q => q.getBoundingClientRect()).filter(q => q.width) : [];
  const low = pieces.length ? pieces.reduce((a2, q) => (q.bottom > a2.bottom ? q : a2)) : null;
  const msvg = low ? pieces.filter(q => q.top < low.bottom - 1 && q.bottom > low.top + 1).sort((p, q) => q.right - p.right)[0] : null;
  if (msvg) { x = X(msvg.right) + 1; y = Y(msvg.top + msvg.height / 2); }
  else if (last && hasContent) { x = X(last.right) + 1; y = Y(last.top + last.height / 2); }
  else {
    const al = cs.textAlign, l = br.left + (pl + (parseFloat(cs.textIndent) || 0)) * scale, r = br.right - pr * scale;
    x = X(al === 'center' ? (l + r) / 2 : al === 'right' || al === 'end' ? r - 6 * scale : l); y = Y(br.top) + pt + lh / 2;
  }
  if (opts.text) put('par', x, y, '¶');

  // in a table: indents and spacing only in the column being worked in (otherwise they would cover the table)
  const cellEl = b.closest('td,th');
  if (cellEl && !(cellFilter && cellFilter(cellEl))) return;
  const inCell = !!cellEl;
  const st = styles ? styles[b.tagName === 'P' ? 'p' : b.tagName.toLowerCase()] : null;

  const first = rects[0];
  const line1Top = first ? first.top : br.top + pt * scale;
  const line1Bot = first ? first.bottom : line1Top + lh * scale;
  const mid = first ? Y(first.top + first.height / 2) : Y(br.top) + pt + lh / 2;
  const second = rects.find(q => first && q.top > first.bottom - 1);
  const mid2 = second ? Y(second.top + second.height / 2) : mid;

  const wrapRightAt = (yTop, yBot) => {
    if (inCell || !floats.right.length) return 0;
    const cbR = br.right - pr * scale;
    let w = 0;
    for (const rf of floats.right) {
      if (rf.isPin && rf.block && rf.block !== b) continue;
      if (rf.top < yBot - 1 && rf.bottom > yTop + 1) {
        const d = (cbR - rf.left) / scale;
        if (d > w) w = d;
      }
    }
    return Math.min(w, Math.max(0, br.width / scale - 16));
  };
  const wrapLeftAt = (yTop, yBot) => {
    if (inCell || !floats.left.length) return 0;
    const cbL = br.left + pl * scale;
    let w = 0;
    for (const lf of floats.left) {
      if (lf.isPin && lf.block && lf.block !== b) continue;
      if (lf.top < yBot - 1 && lf.bottom > yTop + 1) {
        const d = (lf.right - cbL) / scale;
        if (d > w) w = d;
      }
    }
    return Math.min(w, Math.max(0, br.width / scale - 16));
  };
  const wrapR1 = opts.para ? wrapRightAt(line1Top, line1Bot) : 0;

  if (opts.para) {
    // indentation: from the margin to where the text starts, at the height of the text; labels in the margins
    const ml = parseFloat(cs.marginLeft) || 0, mr = parseFloat(cs.marginRight) || 0, ti = parseFloat(cs.textIndent) || 0, hang = parseFloat(b.getAttribute('data-hang')) || 0;
    const wrapL1 = wrapLeftAt(line1Top, line1Bot);
    const wrapL2 = second ? wrapLeftAt(second.top, second.bottom) : wrapL1;
    // a list item's first line hangs too: the room of its symbol up to the text
    const listFirst = !hang && b.parentElement && b.parentElement.tagName === 'LI' && b.parentElement.firstElementChild === b;
    const lmEl = listFirst ? b.querySelector(':scope > .lm:not(.lm-up)') : null, lr = lmEl && lmEl.getBoundingClientRect();
    // a list item's left indent goes to the second line when its first line hangs; a hanging paragraph keeps left indent on line 1
    const paraHang = ti < -0.5;
    const listHangRow = hang > 0 || !!(lr && lr.width > 1);
    const mlY = listHangRow && second ? mid2 : mid;
    const mlWrapL = listHangRow && second ? wrapL2 : wrapL1;
    const segs = [];
    if (ml > 0.5) segs.push({ cls: 'lft', x: X(br.left) - ml + mlWrapL, y: mlY, w: ml, t: `behúzás ${cm(ml)}`, diff: isNot08(ml) });
    if (mr > 0.5) segs.push({ cls: 'rgt', x: X(br.right) - wrapR1, y: mid, w: mr, t: `jobb behúzás ${cm(mr)}`, diff: !blank && (!st || Math.abs(mr / CM - (+st.indentRight || 0)) > 0.02) });
    if (ti > 0.5) segs.push({ cls: 'lft fl', x: X(br.left) + pl + wrapL1, y: mid, w: ti, t: `első sor ${cm(ti)}`, diff: !blank && (!st || Math.abs(ti / CM - Math.max(0, +st.firstLine || 0)) > 0.02) });
    if (paraHang) {
      const hw = Math.abs(ti);
      if (second) segs.push({ cls: 'lft fl', x: X(br.left) + wrapL2, y: mid2, w: hw, t: `függő ${cm(hw)}`, diff: isNot08(hw) });
      else segs.push({ cls: 'lft fl noline', x: X(br.left) + wrapL1, y: mid, w: 0, t: `függő ${cm(hw)}`, diff: isNot08(hw) });
    }
    if (hang > 0) segs.push({ cls: 'lft fl', x: X(br.left) + wrapL2, y: mid2, w: pl, t: `függő ${cm(pl)}`, diff: isNot08(pl) });
    if (lr && lr.width > 1) segs.push({ cls: 'lft fl', x: X(lr.left), y: mid, w: lr.width / scale, t: `függő ${cm(lr.width / scale)}`, diff: isNot08(lr.width / scale) });
    // indents in the same row on the same side: their values in one label (at the leftmost / rightmost one), so the
    // labels never cover each other or the next line's labels
    const sideOf = g => g.cls.split(' ')[0];
    segs.forEach(g => {
      const row = segs.filter(o => sideOf(o) === sideOf(g) && Math.abs(o.y - g.y) < 6);
      const lead = sideOf(g) === 'lft' ? row.reduce((m, o) => o.x < m.x ? o : m, row[0]) : row.reduce((m, o) => o.x + o.w > m.x + m.w ? o : m, row[0]);
      const label = g === lead ? `<i>${row.map(o => o.t).join(' · ')}</i>` : '';
      const diffCls = (g === lead ? row.some(o => o.diff) : g.diff) ? ' diff' : '';
      out.push(`<span class="mk-ind ${g.cls}${bSel ? ' mk-sel' : ''}${diffCls}" style="left:${g.x}px;top:${g.y}px;width:${g.w}px">${label}</span>`);
    });
  }

  // differences from the template's paragraph style
  if (styles) {
    const notes = [];
    const lhAttr = b.getAttribute('data-lh'), sb = b.getAttribute('data-sb'), sa = b.getAttribute('data-sa');
    if (!blank && !inCell && st && lhAttr != null && Math.abs(+lhAttr - (+st.line || 0)) > 0.001) notes.push('sorköz ' + String(+lhAttr).replace('.', ','));
    // space before / after: always shown when it is not 0 (whatever sets it: the paragraph, its style, a list…)
    const ptOf = v => { const m = /^(-?[\d.]+)(pt|px)?$/.exec(String(v).trim()); if (!m) return 0; return m[2] === 'px' ? +m[1] * 0.75 : +m[1]; };
    const csb = ptOf(cs.getPropertyValue('--sb') || '0'), csa = ptOf(cs.getPropertyValue('--sa') || cs.getPropertyValue('--after') || '0');
    const fmt = v => String(Math.round(v * 10) / 10).replace('.', ',');
    // template-matching values stay green; deviations from template are orange; filled when the paragraph is selected
    const same = [];
    const own = (v, k) => v != null && st && Math.abs(+v - (+st[k] || 0)) > 0.01;
    if (Math.abs(csb) > 0.05) (own(sb, 'spaceBefore') ? notes : same).push('előtte ' + fmt(csb) + ' pt');
    if (Math.abs(csa) > 0.05) (own(sa, 'spaceAfter') ? notes : same).push('utána ' + fmt(csa) + ' pt');
    if (opts.para && (notes.length || same.length)) {
      const devsLeft = inCell ? X(br.right) - 2 : X(br.right) - wrapR1 + 22;
      out.push(`<span class="mk-devs${inCell ? ' incell' : ''}${bSel ? ' mk-sel' : ''}" style="left:${devsLeft}px;top:${mid}px">${notes.length ? `<span class="mk-dev">${notes.join(' · ')}</span>` : ''}${same.length ? `<span class="mk-same">${same.join(' · ')}</span>` : ''}</span>`);
    }
    // text runs with their own font, size or letter spacing
    if (opts.text && st && !inCell) for (const sp of b.querySelectorAll('span[style]')) {
      if (sp.closest(SKIP)) continue;
      const ss = sp.style, n2 = [];
      if (ss.fontSize && !blank) { const v = parseFloat(ss.fontSize); if (Math.abs(v - (+st.size || 0)) > 0.01) n2.push(String(v).replace('.', ',') + ' pt'); }
      if (ss.fontFamily && !blank) n2.push(famLabel(ss.fontFamily));   // no template: font, size, line spacing are not 'differences'
      if (ss.letterSpacing && ss.letterSpacing !== 'normal') { const v = parseFloat(ss.letterSpacing); if (Math.abs(v - (+st.letter || 0)) > 0.01) n2.push('betűköz ' + String(v).replace('.', ',') + ' pt'); }
      if (!n2.length) continue;
      const rs = Array.from(sp.getClientRects()).filter(q => q.width > 0);
      const label = esc(n2.join(' · '));
      rs.forEach((q, k) => out.push(`<span class="mk-run${bSel ? ' mk-sel' : ''}" style="left:${X(q.left)}px;top:${Y(q.top)}px;width:${q.width / scale}px;height:${q.height / scale}px">${k === 0 ? `<i>${label}</i>` : ''}</span>`));
    }
  }
}

/** Prezi (opts.fit): how much bigger than on a Doksi page (16 px text) the signs of a block are drawn – never smaller. */
const kOf = b => Math.max(1, (parseFloat(getComputedStyle(b).fontSize) || 16) / 16).toFixed(3);
/** The labels (indents, spacing, tabs, other fonts…) grow only up to 20 pt text; the space and ¶ signs keep growing. */
export const KL_MAX = 20 * 4 / 3 / 16;
const klOf = k => Math.min(+k, KL_MAX).toFixed(3);
const kStyle = (b, opts) => { if (!opts.fit) return ''; const k = kOf(b); return ` style="--k:${k};--kl:${klOf(k)}"`; };
/** opts: what to show – text (spaces, tabs, breaks, ¶, runs in another font / size), para (indents, spacing, line
 *  spacing, hidden cell borders), math (every formula on a coloured background, so text that should be a formula stands out). */
export function drawMarks(layer, editorDom, stackEl, scale, styles = null, famLabel = f => f, blank = false, opts = { text: true, para: true, math: false }, selectedBlocks = null) {
  const sr = stackEl.getBoundingClientRect();
  const X = v => (v - sr.left) / scale, Y = v => (v - sr.top) / scale;
  const isSel = b => !!(b && selectedBlocks && selectedBlocks.has(b));
  const col = editorDom.getBoundingClientRect();
  const range = document.createRange();
  const floats = opts.para ? collectFloats(editorDom, scale) : { left: [], right: [] };
  const ctx = { X, Y, scale, col, styles, famLabel, blank, opts, range, floats };
  const chunks = [];

  // table cells with hidden borders: dashed lines
  if (opts.para) {
    const tblOut = [];
    for (const c of editorDom.querySelectorAll('td,th')) {
      if (c.closest('.pg-row')) continue;
      const cs = getComputedStyle(c), r = c.getBoundingClientRect();
      const hid = side => cs['border' + side + 'Style'] === 'hidden' || cs['border' + side + 'Style'] === 'none' || !parseFloat(cs['border' + side + 'Width']);
      const x0 = X(r.left), y0 = Y(r.top), w = r.width / scale, h = r.height / scale;
      if (hid('Top')) tblOut.push(`<span class="mk-cb h" style="left:${x0}px;top:${y0}px;width:${w}px"></span>`);
      if (hid('Bottom')) tblOut.push(`<span class="mk-cb h" style="left:${x0}px;top:${y0 + h}px;width:${w}px"></span>`);
      if (hid('Left')) tblOut.push(`<span class="mk-cb v" style="left:${x0}px;top:${y0}px;height:${h}px"></span>`);
      if (hid('Right')) tblOut.push(`<span class="mk-cb v" style="left:${x0 + w}px;top:${y0}px;height:${h}px"></span>`);
    }
    if (tblOut.length) chunks.push(`<div class="mk-tbl"${kStyle(editorDom, opts)}>${tblOut.join('')}</div>`);
  }

  const rendered = [];
  for (const b of editorDom.querySelectorAll('p,h1,h2,h3')) {
    if (b.closest('.hf')) continue;
    const br = b.getBoundingClientRect();
    if (isHiddenBlock(b, br)) continue;
    const bSel = isSel(b);
    const out = [];
    renderBlockMarks(b, br, ctx, bSel, out);
    chunks.push(`<div class="mk-b"${kStyle(b, opts)}>${out.join('')}</div>`);
    rendered.push({ b, top: br.top, bottom: br.bottom, sel: bSel });
  }

  layer.innerHTML = chunks.join('');
  const blocks = new WeakMap();
  const divs = layer.querySelectorAll('.mk-b');
  for (let i = 0; i < rendered.length && i < divs.length; i++) {
    const r = rendered[i];
    blocks.set(r.b, { el: divs[i], top: r.top, bottom: r.bottom, sel: r.sel });
  }
  layer._mk = { blocks, scale, blank, optsKey: `${+!!opts.text}${+!!opts.para}${+!!opts.math}${+!!opts.fit}` };
}

/** Incrementally redraw marks for a single paragraph/heading `b` in O(block) time (instant while typing).
 *  Returns `{ updated, layoutShifted }`; if `!updated` or `layoutShifted`, caller should schedule a full `drawMarks`. */
export function updateBlockMarks(layer, b, editorDom, stackEl, scale, styles = null, famLabel = f => f, blank = false, opts = { text: true, para: true, math: false }, isSelected = false) {
  const mk = layer && layer._mk;
  const optsKey = `${+!!opts.text}${+!!opts.para}${+!!opts.math}${+!!opts.fit}`;
  if (!mk || mk.scale !== scale || mk.blank !== blank || mk.optsKey !== optsKey) return { updated: false, layoutShifted: true };
  if (!b || !b.isConnected || b.closest('.hf')) return { updated: false, layoutShifted: true };
  const entry = mk.blocks.get(b);
  if (!entry || !entry.el || !entry.el.isConnected) return { updated: false, layoutShifted: true };
  const br = b.getBoundingClientRect();
  if (isHiddenBlock(b, br)) return { updated: false, layoutShifted: true };
  const layoutShifted = Math.abs(br.top - entry.top) > 0.5 || Math.abs(br.bottom - entry.bottom) > 0.5;
  const sr = stackEl.getBoundingClientRect();
  const X = v => (v - sr.left) / scale, Y = v => (v - sr.top) / scale;
  const col = editorDom.getBoundingClientRect();
  const range = document.createRange();
  const floats = opts.para ? collectFloats(editorDom, scale) : { left: [], right: [] };
  const ctx = { X, Y, scale, col, styles, famLabel, blank, opts, range, floats };
  const out = [];
  renderBlockMarks(b, br, ctx, !!isSelected, out);
  entry.el.innerHTML = out.join('');
  if (opts.fit) { const k = kOf(b); entry.el.style.setProperty('--k', k); entry.el.style.setProperty('--kl', klOf(k)); }
  entry.top = br.top;
  entry.bottom = br.bottom;
  entry.sel = !!isSelected;
  return { updated: true, layoutShifted };
}
